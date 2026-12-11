import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import * as firestore from 'firebase/firestore';
import { createPaymentAccess } from '../js/payment.js';
import { isolatedProject as projectId, isolatedHost, isolatedFirestorePort, isolatedAuthPort, requireIsolatedEmulator } from './isolated-emulator.js';

const { collection, connectFirestoreEmulator, doc, getDocFromServer, getDocsFromServer, getFirestore,
  setDoc, Timestamp, updateDoc } = firestore;
const period = '2024-01-14', arrears = '2024-01-07';
const apps = [];
let env, p1, p2, admin;

async function demoUser(name) {
  const app = initializeApp({ projectId, apiKey: 'demo-jimpitan-key' }, name);
  apps.push(app);
  const auth = getAuth(app), db = getFirestore(app);
  connectAuthEmulator(auth, `http://${isolatedHost}:${isolatedAuthPort}`, { disableWarnings: true });
  connectFirestoreEmulator(db, isolatedHost, isolatedFirestorePort);
  const { user } = await createUserWithEmailAndPassword(auth, `${name}@example.test`, 'emulator-only-123');
  return { ...createPaymentAccess(db, auth, firestore), db, uid: user.uid };
}

before(async () => {
  requireIsolatedEmulator(process.env, { auth: true });
  env = await initializeTestEnvironment({ projectId, firestore: {
    host: isolatedHost, port: isolatedFirestorePort, rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')
  } });
  [p1, p2, admin] = await Promise.all(['p1', 'p2', 'admin'].map(demoUser));
});

after(async () => {
  await Promise.all(apps.map(deleteApp));
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(context => {
    const db = context.firestore();
    return Promise.all([
      ...[[p1, 'petugas'], [p2, 'petugas'], [admin, 'admin']].map(([person, role]) =>
        setDoc(doc(db, 'users', person.uid), { nama: role, role, aktif: true })),
      setDoc(doc(db, 'rumah', 'A001'), { kode: 'A001', namaKK: 'Demo', alamat: 'Blok Uji', aktif: true, periodeMulai: arrears })
    ]);
  });
});

const id = week => `A001_${week}`;
const payRef = (week = period) => doc(admin.db, 'pembayaran', id(week));
const payment = async week => {
  const snap = await getDocFromServer(payRef(week));
  assert.equal(snap.exists(), true);
  return { ...snap.data(), id: snap.id };
};
const logs = async () => (await getDocsFromServer(collection(admin.db, 'auditPembayaran'))).docs.map(snap => snap.data());
const save = (actor, week = period, nominal = 3500, catatan = '') => actor.savePayment(actor.uid, 'A001', week, nominal, catatan);
const cancel = (actor, entry) => actor.cancelPayment(actor.uid, entry);
const business = ({ id: _id, auditTerakhirId: _audit, ...data }) => data;

function checkLog(entries, after, before, jenis, actor) {
  const log = entries.find(entry => entry.aktivitasId === after.auditTerakhirId);
  assert.ok(log, 'Penanda pembayaran menunjuk ke log yang tersimpan');
  assert.ok(log.waktu instanceof Timestamp);
  assert.deepEqual(log, {
    aktivitasId: after.auditTerakhirId, pembayaranId: after.id, rumahId: 'A001', periode: after.periode,
    jenis, aktorUid: actor.uid, waktu: jenis === 'dibatalkan' ? after.dibatalkanPada : after.dibuatPada,
    sebelum: before ? business(before) : null, sesudah: business(after)
  });
}

test('fungsi aplikasi mencatat, membatalkan, mencatat ulang oleh petugas lain, dan membatalkan oleh admin', async () => {
  await save(p1, period, 3500, 'Pembayaran pertama');
  const first = await payment();
  assert.equal(first.petugasId, p1.uid);
  assert.equal((await logs()).length, 1);
  await cancel(p1, first);
  const cancelled = await payment();
  assert.equal(cancelled.status, 'batal');
  assert.equal(cancelled.dibatalkanOleh, p1.uid);
  assert.deepEqual(business(cancelled), { ...business(first), status: 'batal',
    dibatalkanOleh: p1.uid, dibatalkanPada: cancelled.dibatalkanPada });
  assert.equal((await logs()).length, 2);
  await save(p2, period, 4000, 'Ulang');
  const recorded = await payment();
  assert.equal(recorded.petugasId, p2.uid);
  assert.equal(recorded.dibatalkanOleh, null);
  assert.equal(recorded.dibatalkanPada, null);
  assert.equal((await logs()).length, 3);
  await cancel(admin, recorded);
  const final = await payment();
  assert.equal(final.dibatalkanOleh, admin.uid);
  assert.equal(final.petugasId, p2.uid);
  const entries = await logs();
  assert.equal(entries.length, 4);
  assert.equal((await getDocsFromServer(collection(admin.db, 'pembayaran'))).size, 1);
  checkLog(entries, first, null, 'dibuat', p1);
  checkLog(entries, cancelled, first, 'dibatalkan', p1);
  checkLog(entries, recorded, cancelled, 'dicatat_ulang', p2);
  checkLog(entries, final, recorded, 'dibatalkan', admin);
});

test('pembayaran ganda, pembatalan oleh petugas lain, dan UID yang tidak cocok ditolak tanpa perubahan', async () => {
  await save(p1);
  const original = await payment(), entries = await logs();
  await assert.rejects(() => save(p2), /sudah dibayar/);
  await assert.rejects(() => cancel(p2, original), { code: 'permission-denied' });
  await assert.rejects(() => p2.savePayment(p1.uid, 'A001', arrears, 3500, ''), /Sesi sudah berubah/);
  assert.deepEqual(await payment(), original);
  assert.deepEqual(await logs(), entries);
  assert.equal((await getDocFromServer(payRef(arrears))).exists(), false);
});

test('setelah admin membatalkan dan petugas lain mencatat ulang, hanya pemilik baru atau admin berhak membatalkan', async () => {
  await save(p1);
  const first = await payment();
  await cancel(admin, first);
  const cancelled = await payment();
  await save(p2);
  const recorded = await payment();
  const entries = await logs();
  assert.equal(recorded.petugasId, p2.uid);
  assert.equal(recorded.dibatalkanOleh, null);
  assert.equal(entries.length, 3);
  checkLog(entries, cancelled, first, 'dibatalkan', admin);
  checkLog(entries, recorded, cancelled, 'dicatat_ulang', p2);
  await assert.rejects(() => cancel(p1, recorded), { code: 'permission-denied' });
  assert.deepEqual(await payment(), recorded);
  assert.deepEqual(await logs(), entries);
  await cancel(p2, recorded);
  const final = await payment(), finalEntries = await logs();
  assert.equal(final.dibatalkanOleh, p2.uid);
  assert.equal(finalEntries.length, 4);
  checkLog(finalEntries, final, recorded, 'dibatalkan', p2);
});

test('pembatalan dari tampilan lama ditolak oleh timestamp dan oleh penanda versi', async () => {
  await save(p1);
  const stale = await payment();
  await cancel(p1, stale);
  await save(p1, period, 3500, 'Versi baru');
  const fresh = await payment(), entries = await logs();
  await assert.rejects(() => cancel(p1, stale), /Catatan sudah berubah/);
  await assert.rejects(() => cancel(p1, { ...fresh, auditTerakhirId: stale.auditTerakhirId }), /Catatan sudah berubah/);
  await assert.rejects(() => cancel(p1, { ...fresh, dibuatPada: Timestamp.fromMillis(0) }), /Catatan sudah berubah/);
  assert.deepEqual(await payment(), fresh);
  assert.deepEqual(await logs(), entries);
  await cancel(p1, fresh);
  checkLog(await logs(), await payment(), fresh, 'dibatalkan', p1);
});

for (const status of ['valid', 'batal']) {
  test(`pembayaran lama ${status} diproses tanpa membuat histori retrospektif`, async () => {
    const time = Timestamp.fromMillis(1705190400000);
    const legacy = { rumahId: 'A001', periode: period, nominal: 3500, petugasId: p1.uid, status,
      dibatalkanOleh: status === 'batal' ? p1.uid : null, dibatalkanPada: status === 'batal' ? time : null,
      catatan: 'Data lama', dibuatPada: time };
    await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'pembayaran', id(period)), legacy));
    const before = await payment();
    assert.equal(before.auditTerakhirId, undefined);
    assert.equal((await logs()).length, 0);
    if (status === 'valid') await cancel(p1, before);
    else await save(p2);
    const entries = await logs();
    assert.equal(entries.length, 1);
    checkLog(entries, await payment(), before, status === 'valid' ? 'dibatalkan' : 'dicatat_ulang', status === 'valid' ? p1 : p2);
  });
}

test('transaksi aplikasi bersamaan menyisakan satu pembayaran valid dan satu log pemenang', async () => {
  const actors = [p1, p2];
  const results = await Promise.allSettled(actors.map(actor => save(actor)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const winner = actors[results.findIndex(result => result.status === 'fulfilled')];
  const after = await payment(), entries = await logs();
  assert.equal(after.status, 'valid');
  assert.equal(after.petugasId, winner.uid);
  assert.equal((await getDocsFromServer(collection(admin.db, 'pembayaran'))).size, 1);
  assert.equal(entries.length, 1);
  checkLog(entries, after, null, 'dibuat', winner);
});

test('penolakan Rules tidak menyisakan payment/log parsial, baik create maupun pencatatan ulang', async () => {
  await assert.rejects(() => save(p1, period, 0), { code: 'permission-denied' });
  assert.equal((await getDocFromServer(payRef())).exists(), false);
  assert.equal((await logs()).length, 0);
  await save(p1);
  await cancel(p1, await payment());
  const before = await payment(), entries = await logs();
  const house = doc(admin.db, 'rumah', 'A001');
  await updateDoc(house, { aktif: false });
  await assert.rejects(() => save(p2), { code: 'permission-denied' });
  assert.deepEqual(await payment(), before);
  assert.deepEqual(await logs(), entries);
  await updateDoc(house, { aktif: true });
  await save(p2);
  checkLog(await logs(), await payment(), before, 'dicatat_ulang', p2);
});

test('pembayaran tunggakan mempertahankan ID dan periode lama tanpa mengubah pembayaran periode berikutnya', async () => {
  await save(p1);
  const later = await payment();
  await save(p2, arrears, 3500, 'Tunggakan');
  const older = await payment(arrears);
  assert.equal(older.id, id(arrears));
  assert.equal(older.periode, arrears);
  assert.equal(older.status, 'valid');
  assert.deepEqual(await payment(), later);
  const entries = await logs();
  assert.equal(entries.length, 2);
  checkLog(entries, older, null, 'dibuat', p2);
});