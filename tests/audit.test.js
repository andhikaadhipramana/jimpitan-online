import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createActorLookup, createAuditAccess, normalizeAuditFilters } from '../js/audit-data.js';
import { AUDIT_PAGE_CACHE, createAuditController, renderAuditItem } from '../js/audit.js';

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

test('filter audit menormalisasi kode dan menolak jenis, kode, atau Minggu yang tidak valid', () => {
  assert.deepEqual(normalizeAuditFilters({ jenis: 'dibuat', rumahId: ' a001 ', periode: '2026-12-06' }),
    { jenis: 'dibuat', rumahId: 'A001', periode: '2026-12-06' });
  assert.deepEqual(normalizeAuditFilters(), { jenis: '', rumahId: '', periode: '' });
  for (const input of [{ jenis: 'constructor' }, { rumahId: 'A/01' }, { periode: '2026-12-07' }, { periode: '2026-02-29' }]) {
    assert.throws(() => normalizeAuditFilters(input));
  }
});

test('query memakai filter server, snapshot utuh, dan limit 21 pada kedua arah; lookahead tidak tampil', async () => {
  const docs = Array.from({ length: 21 }, (_, i) => ({ id: `id-${i}`, data: () => ({ id: 'ignored' }) }));
  const sdk = Object.fromEntries(['collection', 'query', 'where', 'orderBy', 'startAfter', 'endBefore', 'limit', 'limitToLast']
    .map(method => [method, (...args) => [method, ...args]]));
  let input;
  const read = createAuditAccess('db', { ...sdk, async getDocsFromServer(query) { input = query; return { docs }; } });
  const filters = { jenis: 'dibuat', rumahId: 'A001', periode: '2026-12-06' };
  const result = await read({ filters });
  assert.deepEqual(input, ['query', ['collection', 'db', 'auditPembayaran'], ['where', 'jenis', '==', 'dibuat'],
    ['where', 'rumahId', '==', 'A001'], ['where', 'periode', '==', '2026-12-06'], ['orderBy', 'waktu', 'desc'], ['limit', 21]]);
  assert.equal(result.items.length, 20);
  assert.equal(result.items.at(-1).id, 'id-19');
  assert.equal(result.nextCursor, docs[19]);
  assert.equal(result.hasNext, true);
  assert.equal(result.hasPrevious, false);
  await read({ filters, cursor: result.nextCursor });
  assert.deepEqual(input.slice(-2), [['startAfter', docs[19]], ['limit', 21]]);
  const back = await read({ filters, cursor: docs[20], backwards: true });
  assert.deepEqual(input.slice(-2), [['endBefore', docs[20]], ['limitToLast', 21]]);
  assert.equal(back.firstCursor, docs[1]);
  assert.equal(back.items[0].id, 'id-1');
  assert.equal(back.hasPrevious, true);
});

test('lookup mendeduplikasi request, menyimpan profil hilang, dan mencoba ulang kegagalan jaringan', async () => {
  const calls = [], response = deferred();
  const lookup = createActorLookup(uid => {
    calls.push(uid);
    if (uid === 'hilang') return response.promise;
    if (calls.filter(value => value === uid).length === 1) throw new Error('offline');
    return { nama: ' Nama baru ' };
  });
  const first = lookup('hilang');
  assert.equal(lookup('hilang'), first);
  response.resolve(null);
  assert.equal(await first, null);
  assert.equal(await lookup('hilang'), null);
  assert.equal(await lookup('aktor'), null);
  assert.equal(await lookup('aktor'), 'Nama baru');
  assert.equal(await lookup('aktor'), 'Nama baru');
  assert.equal(await lookup('unsafe/path'), null);
  assert.deepEqual(calls, ['hilang', 'aktor', 'aktor']);
});

const page = (number, { actor = `aktor-${number}`, hasNext = true } = {}) => ({
  items: [{ id: `row-${number}`, aktorUid: actor }], firstCursor: `first-${number}`, nextCursor: `last-${number}`,
  hasPrevious: number > 1, hasNext
});

function fixture(options = {}) {
  let session = { uid: 'admin', role: 'admin' }, active = true;
  const states = [], names = [], requests = [];
  const controller = createAuditController({ getSession: () => session, isActive: () => active,
    listAuditPage: request => { requests.push(request); return options.query?.(request) ?? Promise.resolve(page(1)); },
    getUser: options.getUser ?? (() => null), onState: state => states.push(state), onActor: (...data) => names.push(data) });
  return { controller, states, names, requests, session: value => { session = value; }, active: value => { active = value; } };
}

test('query lama yang selesai setelah filter berubah tidak mengubah tampilan atau mulai lookup profil', async () => {
  const old = deferred();
  const { controller, states, names, requests } = fixture({ query: ({ filters }) => filters.jenis ? page(2) : old.promise,
    getUser: uid => ({ nama: uid }) });
  const pending = controller.apply({});
  await controller.apply({ jenis: 'dibuat' });
  const snapshot = states.slice();
  old.resolve(page(1));
  await pending;
  assert.deepEqual(states, snapshot);
  assert.equal(states.at(-1).page.items[0].id, 'row-2');
  assert.deepEqual(names, [['aktor-2', 'aktor-2']]);
  assert.equal(requests.length, 2);
});

for (const change of ['logout', 'akses dicabut', 'pindah tampilan']) {
  test(`hasil query dan nama lama diabaikan setelah ${change}, termasuk ketika admin masuk kembali`, async () => {
    const first = deferred(), second = deferred(), lookupStarted = deferred();
    const f = fixture({ query: ({ filters }) => filters.jenis ? first.promise : page(1), getUser: () => {
      lookupStarted.resolve();
      return second.promise;
    } });
    const pendingName = f.controller.apply({});
    await lookupStarted.promise;
    const pendingQuery = f.controller.apply({ jenis: 'dibatalkan' });
    if (change === 'pindah tampilan') f.active(false);
    else f.session(change === 'logout' ? null : { uid: 'admin', role: 'petugas' });
    f.controller.reset();
    f.session({ uid: 'admin', role: 'admin' });
    f.active(true);
    second.resolve({ nama: 'Tidak boleh tampil' });
    first.reject(new Error('Error sudah kedaluwarsa'));
    await Promise.all([pendingName, pendingQuery]);
    assert.deepEqual(f.states.at(-1), { kind: 'reset' });
    assert.deepEqual(f.names, []);
  });
}

test('petugas tidak menjalankan query; retry memakai filter aktif dan berhasil setelah error', async () => {
  const f = fixture({ query: ({ filters }) => {
    assert.equal(filters.rumahId, 'A001');
    if (f.requests.length === 1) throw new Error('offline');
    return page(1);
  } });
  f.session({ uid: 'p1', role: 'petugas' });
  await f.controller.apply({});
  assert.equal(f.requests.length, 0);
  f.session({ uid: 'admin', role: 'admin' });
  await f.controller.apply({ rumahId: 'a001' });
  assert.equal(f.states.at(-1).kind, 'error');
  await f.controller.retry();
  assert.equal(f.states.at(-1).kind, 'page');
  assert.equal(f.requests.length, 2);
});

test('cache halaman LRU dibatasi lima; halaman yang terlepas memakai cursor balik', async () => {
  const f = fixture({ query: ({ cursor, backwards }) => page(cursor ? Number(cursor.split('-')[1]) + (backwards ? -1 : 1) : 1) });
  await f.controller.apply({});
  for (let i = 0; i < AUDIT_PAGE_CACHE; i++) await f.controller.next();
  assert.equal(f.requests.length, 6);
  for (let i = 0; i < AUDIT_PAGE_CACHE - 1; i++) await f.controller.previous();
  assert.equal(f.requests.length, 6);
  await f.controller.previous();
  assert.equal(f.requests.length, 7);
  assert.deepEqual(f.requests.at(-1), { filters: normalizeAuditFilters(), cursor: 'first-2', backwards: true });
  assert.equal(f.states.at(-1).page.number, 1);
});

test('Muat terbaru kembali ke halaman pertama dan memakai nama profil terbaru', async () => {
  let name = 'Nama awal';
  const f = fixture({ query: ({ cursor }) => page(cursor ? 2 : 1, { actor: 'aktor' }), getUser: () => ({ nama: name }) });
  await f.controller.apply({ rumahId: 'A001' });
  name = 'Nama terbaru';
  await f.controller.next();
  assert.equal(f.names.at(-1)[1], 'Nama awal');
  await f.controller.refresh();
  assert.equal(f.states.at(-1).page.number, 1);
  assert.equal(f.requests.at(-1).filters.rumahId, 'A001');
  assert.equal(f.names.at(-1)[1], 'Nama terbaru');
});

test('penolakan akses pada halaman lanjut membuang halaman cache dan cache nama', async () => {
  let blocked = true, profileReads = 0;
  const f = fixture({ query: ({ cursor, backwards }) => {
    if (cursor && !backwards && blocked) throw Object.assign(new Error('access revoked'), { code: 'permission-denied' });
    return page(cursor && !backwards ? 2 : 1, { actor: 'aktor' });
  }, getUser: () => ({ nama: `Nama ${++profileReads}` }) });
  await f.controller.apply({});
  await f.controller.next();
  assert.equal(f.states.at(-1).error.code, 'permission-denied');
  await f.controller.previous();
  assert.equal(f.requests.length, 2);
  blocked = false;
  await f.controller.retry();
  assert.equal(f.states.at(-1).page.number, 1);
  assert.equal(f.requests.at(-1).cursor, undefined);
  assert.equal(profileReads, 2);
  await f.controller.next();
  assert.equal(f.requests.at(-1).cursor, 'last-1');
  assert.equal(f.states.at(-1).page.number, 2);
});

test('halaman lanjut kosong tidak disimpan; filter baru membersihkan cursor', async () => {
  const f = fixture({ query: ({ cursor }) => cursor ? { items: [] } : page(1) });
  await f.controller.apply({});
  await f.controller.next();
  assert.equal(f.states.at(-1).kind, 'stale');
  await f.controller.apply({ rumahId: 'a001' });
  assert.equal(f.states.at(-1).page.number, 1);
  assert.equal(f.requests.at(-1).cursor, undefined);
  assert.equal(f.requests.at(-1).filters.rumahId, 'A001');
});

test('lookup halaman mencakup UID snapshot yang unik, tanpa mengulang profil yang tidak ada', async () => {
  const reads = [];
  const f = fixture({ query: () => ({ ...page(1), items: [
    { aktorUid: 'admin', sebelum: { petugasId: 'p1', dibatalkanOleh: null }, sesudah: { petugasId: 'p1', dibatalkanOleh: 'admin' } },
    { aktorUid: 'p2', sebelum: { petugasId: 'p1', dibatalkanOleh: 'admin' }, sesudah: { petugasId: 'p2', dibatalkanOleh: 'missing' } }
  ] }), getUser: uid => { reads.push(uid); return uid === 'missing' ? null : { nama: uid }; } });
  await f.controller.apply({});
  await f.controller.apply({ rumahId: 'A001' });
  assert.deepEqual(reads, ['admin', 'p1', 'p2', 'missing']);
  assert.deepEqual(f.names.slice(-3), [['admin', 'admin'], ['p1', 'p1'], ['p2', 'p2']]);
});

test('render memakai node teks untuk markup, membedakan null dan data rusak, serta memformat waktu WIB', () => {
  const modelNode = (tag, textContent) => ({ tag, textContent, children: [], append(...children) { this.children.push(...children); },
    set innerHTML(_) { assert.fail('Data audit tidak boleh menjadi HTML'); } });
  const flatten = element => [element, ...element.children.flatMap(flatten)];
  const note = '<img src=x onerror=alert(1)>'; const uid = '<script>aktor</script>';
  const item = { jenis: 'dibatalkan', aktorUid: uid, periode: '2026-12-06', waktu: { toDate: () => new Date('2026-12-06T17:01:00Z') },
    sebelum: null, sesudah: { nominal: '3500', catatan: note, dibuatPada: { toDate: () => new Date(NaN) } } };
  const { article, identities } = renderAuditItem(item, modelNode);
  const entries = flatten(article), texts = entries.map(element => element.textContent);
  assert.equal(identities[0][0], uid);
  assert.equal(identities[0][1].textContent, `Petugas tidak diketahui (UID ${uid})`);
  assert.ok(texts.includes(note) && texts.includes(`UID ${uid}`) && texts.includes('Informasi teknis (UID)'));
  assert.ok(texts.includes('6 Desember 2026'));
  assert.ok(entries.every(({ tag }) => tag !== 'img' && tag !== 'script'));
  assert.ok(texts.includes('Nominal catatan yang dibatalkan'));
  assert.ok(texts.includes('Belum ada pembayaran sebelum aktivitas ini.'));
  assert.ok(texts.some(value => /7 Des 2026.*00[.:]01 WIB/.test(value ?? '')));
  assert.ok(texts.includes('—') && !texts.some(value => /Rp/.test(value ?? '')));
  const incomplete = flatten(renderAuditItem({ jenis: 'toString' }, modelNode).article).map(element => element.textContent);
  assert.equal(incomplete.filter(value => value === 'Data snapshot tidak lengkap.').length, 2);
  assert.ok(incomplete.includes('Jenis tidak diketahui') && incomplete.includes('UID tidak tersedia'));
});