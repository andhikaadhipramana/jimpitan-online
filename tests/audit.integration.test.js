import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as firestore from 'firebase/firestore';
import { createAuditAccess } from '../js/audit-data.js';
import { isolatedProject as projectId, isolatedHost, isolatedFirestorePort, requireIsolatedEmulator } from './isolated-emulator.js';

const { doc, Timestamp, writeBatch } = firestore;
const period = '2026-12-06', otherPeriod = '2026-11-29';
const created = Timestamp.fromMillis(Date.UTC(2026, 11, 6));
const common = { rumahId: 'A001', periode: period, jenis: 'dibuat' };
const logged = [];
let env, read;

before(async () => {
  requireIsolatedEmulator();
  env = await initializeTestEnvironment({ projectId, firestore: { host: isolatedHost, port: isolatedFirestorePort,
    rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') } });
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore(), batch = writeBatch(db);
    batch.set(doc(db, 'users', 'admin'), { nama: 'Admin', role: 'admin', aktif: true });
    batch.set(doc(db, 'users', 'petugas'), { nama: 'Petugas', role: 'petugas', aktif: true });
    batch.set(doc(db, 'users', 'nonaktif'), { nama: 'Nonaktif', role: 'admin', aktif: false });
    function add(number, data, waktu = created) {
      const id = `audit-${String(number).padStart(3, '0')}`;
      const fields = { ...data, aktivitasId: id, pembayaranId: `${data.rumahId}_${data.periode}`, waktu,
        aktorUid: 'petugas', sebelum: null, sesudah: { nominal: 3500 } };
      batch.set(doc(db, 'auditPembayaran', id), fields);
      logged.push({ id, ...fields });
    }
    for (let i = 0; i < 21; i++) add(i, common);
    for (let i = 21; i < 41; i++) add(i, { ...common, jenis: 'dibatalkan' });
    add(41, { ...common, rumahId: 'B002', jenis: 'dicatat_ulang' }, Timestamp.fromMillis(created.toMillis() + 1000));
    add(42, { ...common, rumahId: 'B002', periode: otherPeriod }, Timestamp.fromMillis(created.toMillis() - 1000));
    await batch.commit();
  });
  read = createAuditAccess(env.authenticatedContext('admin').firestore(), firestore);
});

after(async () => { await env?.cleanup(); });

function expected(filters) {
  return logged.filter(item => Object.entries(filters).every(([key, value]) => item[key] === value))
    .sort((a, b) => b.waktu.toMillis() - a.waktu.toMillis() || b.id.localeCompare(a.id)).map(item => item.id);
}

async function traverse(filters) {
  let cursor;
  const pages = [];
  do {
    const result = await read({ filters, cursor });
    pages.push(result);
    if (!result.hasNext) break;
    assert.equal(result.nextCursor.id, result.items.at(-1).id);
    assert.ok(pages.length < 5, 'Cursor harus maju');
    cursor = result.nextCursor;
  } while (true);
  return pages;
}

test('semua delapan kombinasi filter menghasilkan tepat dokumen yang cocok dalam urutan server', async () => {
  const fields = Object.keys(common);
  for (let mask = 0; mask < 8; mask++) {
    const filters = Object.fromEntries(fields.filter((_, i) => mask & (1 << i)).map(field => [field, common[field]]));
    const pages = await traverse(filters);
    assert.deepEqual(pages.flatMap(page => page.items.map(item => item.id)), expected(filters), JSON.stringify(filters));
  }
});

for (const [size, filters, lengths] of [
  [0, { rumahId: 'Z999' }, [0]], [1, { jenis: 'dicatat_ulang' }, [1]],
  [20, { jenis: 'dibatalkan' }, [20]], [21, common, [20, 1]], [43, {}, [20, 20, 3]]
]) {
  test(`cursor audit memuat ${size} dokumen tanpa duplikasi atau kehilangan`, async () => {
    const pages = await traverse(filters);
    assert.deepEqual(pages.map(page => page.items.length), lengths);
    assert.deepEqual(pages.map(page => page.hasNext), lengths.map((_, i) => i !== lengths.length - 1));
    const ids = pages.flatMap(page => page.items.map(item => item.id));
    assert.equal(new Set(ids).size, size);
    assert.deepEqual(ids, expected(filters));
    for (let i = 1; i < pages.length; i++) {
      const back = await read({ filters, cursor: pages[i].firstCursor, backwards: true });
      assert.deepEqual(back.items.map(item => item.id), pages[i - 1].items.map(item => item.id));
      assert.equal(back.hasPrevious, i > 1);
      assert.equal(back.hasNext, true);
    }
  });
}

test('admin aktif dapat query; petugas, anonim, dan admin nonaktif ditolak', async () => {
  assert.ok((await read({ filters: common })).items.length);
  for (const context of ['petugas', 'nonaktif', null].map(uid => uid ? env.authenticatedContext(uid) : env.unauthenticatedContext())) {
    const denied = createAuditAccess(context.firestore(), firestore);
    await assert.rejects(() => denied({ filters: common }), { code: 'permission-denied' });
  }
});