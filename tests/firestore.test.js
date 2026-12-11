import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { isolatedProject, isolatedHost, isolatedFirestorePort, requireIsolatedEmulator } from './isolated-emulator.js';
import {
  collection, deleteDoc, doc, getDoc, getDocFromServer, getDocs, getDocsFromServer, query, runTransaction,
  serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch
} from 'firebase/firestore';

const period = '2024-01-07';
const id = `A001_${period}`;
const house = { kode: 'A001', namaKK: 'Contoh', alamat: 'Blok A', aktif: true, periodeMulai: period };
const profile = (role = 'petugas', aktif = true) => ({ nama: 'Contoh', role, aktif });
const payment = (uid = 'p1', extra = {}) => ({
  rumahId: 'A001', periode: period, nominal: 3500, petugasId: uid, status: 'valid',
  dibatalkanOleh: null, dibatalkanPada: null, catatan: '', dibuatPada: serverTimestamp(), ...extra
});
const cancellation = uid => ({ status: 'batal', dibatalkanOleh: uid, dibatalkanPada: serverTimestamp() });

let env;
const client = uid => uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore();
const pay = (db, key = id) => doc(db, 'pembayaran', key);
const audit = (db, key) => key ? doc(db, 'auditPembayaran', key) : doc(collection(db, 'auditPembayaran'));
const business = ({ auditTerakhirId, ...data }) => data;

function pair(db, uid, next, { before = null, key = id, log = audit(db), linkedId = log.id, kind,
  logFields = {}, cancel = false } = {}) {
  const target = pay(db, key);
  const data = { ...next, auditTerakhirId: linkedId };
  const entry = { aktivitasId: log.id, pembayaranId: key, rumahId: next.rumahId, periode: next.periode,
    jenis: kind ?? (cancel ? 'dibatalkan' : before ? 'dicatat_ulang' : 'dibuat'), aktorUid: uid,
    waktu: serverTimestamp(), sebelum: before ? business(before) : null, sesudah: business(next), ...logFields };
  return { target, log, data, entry, write(writer) { writer.set(target, data); writer.set(log, entry); } };
}

function commit(db, changes) {
  const batch = writeBatch(db);
  changes.write(batch);
  return batch.commit();
}

function record(db, uid = 'p1', extra = {}, options) {
  return commit(db, pair(db, uid, payment(uid, extra), options));
}

function cancelRecorded(db, uid, before, extra = {}, options = {}) {
  return commit(db, pair(db, uid, { ...business(before), ...cancellation(uid), ...extra },
    { before, cancel: true, ...options }));
}

before(async () => {
  requireIsolatedEmulator();
  env = await initializeTestEnvironment({ projectId: isolatedProject, firestore: { host: isolatedHost, port: isolatedFirestorePort,
    rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')
  } });
});
after(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'users', 'admin'), profile('admin')),
      setDoc(doc(db, 'users', 'p1'), profile()), setDoc(doc(db, 'users', 'p2'), profile()),
      setDoc(doc(db, 'users', 'nonaktif'), profile('petugas', false)),
      setDoc(doc(db, 'rumah', 'A001'), house)
    ]);
  });
});

test('anonim, akun nonaktif, dan akun tanpa profil tidak dapat membaca data', async () => {
  for (const uid of [null, 'nonaktif', 'belum-terdaftar']) {
    const db = client(uid);
    await assertFails(getDoc(doc(db, 'rumah', 'A001')));
    await assertFails(getDoc(pay(db)));
    await assertFails(record(db, uid ?? 'p1'));
    if (uid) await assertFails(getDoc(doc(db, 'users', uid)));
  }
});

test('profil pribadi, pengelolaan admin, dan larangan menambah admin dari klien', async () => {
  const p1 = client('p1'), admin = client('admin');
  await assertSucceeds(getDoc(doc(p1, 'users', 'p1')));
  await assertFails(getDoc(doc(p1, 'users', 'p2')));
  await assertFails(getDocs(collection(p1, 'users')));
  await assertFails(updateDoc(doc(p1, 'users', 'p1'), { role: 'admin' }));
  await assertSucceeds(getDocs(collection(admin, 'users')));
  await assertSucceeds(setDoc(doc(admin, 'users', 'p3'), profile()));
  await assertFails(setDoc(doc(admin, 'users', 'admin2'), profile('admin')));
  await assertSucceeds(updateDoc(doc(admin, 'users', 'p1'), { aktif: false }));
  await assertFails(getDoc(doc(p1, 'rumah', 'A001')));
});

test('hanya admin menulis rumah; kode harus sama dengan ID; seeder 10 rumah berhasil', async () => {
  const p1 = client('p1'), admin = client('admin');
  await assertSucceeds(getDocs(collection(p1, 'rumah')));
  await assertFails(updateDoc(doc(p1, 'rumah', 'A001'), { aktif: false }));
  await assertFails(setDoc(doc(admin, 'rumah', 'A002'), house));
  await assertSucceeds(updateDoc(doc(admin, 'rumah', 'A001'), { alamat: 'Blok A No. 1' }));
  await assertSucceeds(runTransaction(admin, async tx => {
    const refs = Array.from({ length: 10 }, (_, i) => doc(admin, 'rumah', `B${String(i).padStart(3, '0')}`));
    await Promise.all(refs.map(ref => tx.get(ref)));
    refs.forEach(ref => tx.set(ref, { ...house, kode: ref.id }));
  }));
});

test('cek dokumen petugas lain diizinkan, daftar hanya petugas sendiri', async () => {
  const p1 = client('p1'), p2 = client('p2'), admin = client('admin');
  await assertSucceeds(record(p1));
  assert.equal((await assertSucceeds(getDoc(pay(p2)))).data().status, 'valid');
  assert.equal((await assertSucceeds(getDoc(pay(p2, 'A001_2024-01-14')))).exists(), false);
  await assertFails(getDocs(collection(p1, 'pembayaran')));
  await assertFails(getDocs(query(collection(p1, 'pembayaran'), where('petugasId', '==', 'p2'))));
  assert.equal((await assertSucceeds(getDocs(query(collection(p1, 'pembayaran'), where('petugasId', '==', 'p1'))))).size, 1);
  assert.equal((await assertSucceeds(getDocs(query(collection(admin, 'pembayaran'), where('periode', '==', period))))).size, 1);
});

test('validasi nominal, pemilik, ID, tanggal, status, dan rumah', async () => {
  const p1 = client('p1'), admin = client('admin');
  for (const fields of [{ nominal: 0 }, { nominal: -1 }, { nominal: '3500' }, { nominal: 1.5 },
    { petugasId: 'p2' }, { status: 'batal' }, { dibuatPada: null }, { catatan: 'x'.repeat(301) }]) {
    await assertFails(record(p1, 'p1', fields));
  }
  await assertFails(record(p1, 'p1', {}, { key: 'wrong' }));
  for (const invalid of ['2024-01-08', '2024-02-30', '2023-12-31', '2099-01-04']) {
    await assertFails(record(p1, 'p1', { periode: invalid }, { key: `A001_${invalid}` }));
  }
  await assertFails(record(p1, 'p1', { rumahId: 'B001' }, { key: `B001_${period}` }));
  await assertSucceeds(updateDoc(doc(admin, 'rumah', 'A001'), { aktif: false }));
  await assertFails(record(p1));
});

test('duplikat ditolak, pembatalan dibatasi, dokumen batal dapat diisi petugas lain', async () => {
  const p1 = client('p1'), p2 = client('p2'), admin = client('admin');
  await assertSucceeds(record(p1));
  const valid = await stored(pay(admin));
  await assertFails(record(p1, 'p1', {}, { before: valid }));
  await assertFails(record(admin, 'admin', {}, { before: valid }));
  await assertFails(cancelRecorded(p2, 'p2', valid));
  await assertFails(cancelRecorded(p1, 'p1', valid, { nominal: 9999 }));
  await assertSucceeds(cancelRecorded(p1, 'p1', valid));
  const cancelled = await stored(pay(p2));
  assert.equal(cancelled.dibatalkanOleh, 'p1');
  await assertSucceeds(record(p2, 'p2', {}, { before: cancelled }));
  await assertSucceeds(cancelRecorded(admin, 'admin', await stored(pay(admin))));
  assert.equal((await getDoc(pay(p2))).data().dibatalkanOleh, 'admin');
  await assertFails(deleteDoc(pay(admin)));
  await assertFails(deleteDoc(pay(p2)));
});

test('dua transaksi untuk rumah dan minggu yang sama hanya menghasilkan satu pembayaran', async () => {
  const concurrentRecord = uid => {
    const db = client(uid);
    const changes = pair(db, uid, payment(uid));
    return runTransaction(db, async tx => {
      const target = pay(db);
      if ((await tx.get(target)).data()?.status === 'valid') throw new Error('Periode ini sudah dibayar.');
      changes.write(tx);
    });
  };
  const results = await Promise.allSettled([concurrentRecord('p1'), concurrentRecord('p2')]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const ledger = await getDocs(collection(client('admin'), 'pembayaran'));
  assert.equal(ledger.size, 1);
  assert.equal(ledger.docs[0].data().nominal, 3500);
  const logs = await getDocsFromServer(collection(client('admin'), 'auditPembayaran'));
  assert.equal(logs.size, 1);
  assert.equal(logs.docs[0].id, ledger.docs[0].data().auditTerakhirId);
  assert.equal(logs.docs[0].data().aktorUid, ledger.docs[0].data().petugasId);
});

async function stored(ref) {
  const snapshot = await assertSucceeds(getDocFromServer(ref));
  assert.equal(snapshot.exists(), true, `Fixture harus ada: ${ref.path}`);
  return snapshot.data();
}

async function assertMissing(ref) {
  const snapshot = await assertSucceeds(getDocFromServer(ref));
  assert.equal(snapshot.exists(), false, `Dokumen tidak boleh dibuat: ${ref.path}`);
}

async function assertReadAccessDenied(db, admin, uid) {
  assert.deepEqual(await stored(doc(admin, 'rumah', 'A001')), house);
  await stored(doc(admin, 'users', uid));
  assert.equal((await stored(pay(admin))).status, 'valid');

  for (const [name, key] of [['users', uid], ['rumah', 'A001'], ['pembayaran', id]]) {
    await assertFails(getDocFromServer(doc(db, name, key)));
    const allowed = await assertSucceeds(getDocsFromServer(collection(admin, name)));
    assert.ok(allowed.docs.some(snapshot => snapshot.id === key));
    await assertFails(getDocsFromServer(collection(db, name)));
  }
}

test('anonim ditolak membaca dokumen yang ada dan membuat query pada ketiga koleksi', async () => {
  await assertSucceeds(record(client('p1')));
  await assertReadAccessDenied(client(), client('admin'), 'p1');
});

test('anonim ditolak membuat pembayaran dengan payload yang diterima untuk petugas aktif', async () => {
  const admin = client('admin');
  await assertMissing(pay(admin));
  await assertFails(record(client()));
  await assertMissing(pay(admin));
  await assertSucceeds(record(client('p1')));
  assert.equal((await stored(pay(admin))).petugasId, 'p1');
});

test('akun nonaktif ditolak membaca dokumen yang ada dan membuat query pada ketiga koleksi', async () => {
  const db = client('nonaktif');
  await assertSucceeds(record(client('p1')));
  await assertReadAccessDenied(db, client('admin'), 'nonaktif');
  await assertFails(getDocsFromServer(query(collection(db, 'pembayaran'), where('petugasId', '==', 'nonaktif'))));
});

test('akun nonaktif tidak dapat membuat pembayaran yang sah, mengubah profil, atau menulis rumah', async () => {
  const uid = 'nonaktif', db = client(uid), admin = client('admin');
  const ownProfile = doc(admin, 'users', uid);
  const existingHouse = doc(admin, 'rumah', 'A001');
  const newHouse = { ...house, kode: 'A002' };
  assert.deepEqual(await stored(ownProfile), profile('petugas', false));
  assert.deepEqual(await stored(existingHouse), house);
  await assertMissing(pay(admin));
  await assertMissing(doc(admin, 'rumah', newHouse.kode));

  await assertFails(record(db, uid));
  await assertFails(updateDoc(doc(db, 'users', uid), { aktif: true }));
  await assertFails(setDoc(doc(db, 'rumah', newHouse.kode), newHouse));
  await assertFails(updateDoc(doc(db, 'rumah', 'A001'), { alamat: 'Blok Uji' }));

  await assertMissing(pay(admin));
  await assertMissing(doc(admin, 'rumah', newHouse.kode));
  assert.deepEqual(await stored(ownProfile), profile('petugas', false));
  assert.deepEqual(await stored(existingHouse), house);

  await assertSucceeds(updateDoc(ownProfile, { aktif: true }));
  await assertSucceeds(record(db, uid));
  assert.equal((await stored(pay(admin))).petugasId, uid);
});

test('petugas yang dinonaktifkan tidak dapat membatalkan pembayaran miliknya sendiri', async () => {
  const db = client('p1'), admin = client('admin');
  const ownProfile = doc(admin, 'users', 'p1');
  await assertSucceeds(record(db));
  const original = await stored(pay(admin));
  assert.equal(original.status, 'valid');
  assert.equal(original.petugasId, 'p1');
  await assertSucceeds(updateDoc(ownProfile, { aktif: false }));
  await assertFails(cancelRecorded(db, 'p1', original));
  assert.deepEqual(await stored(pay(admin)), original);

  await assertSucceeds(updateDoc(ownProfile, { aktif: true }));
  await assertSucceeds(cancelRecorded(db, 'p1', original));
  assert.equal((await stored(pay(admin))).dibatalkanOleh, 'p1');
});

test('petugas aktif tidak dapat mengubah aktif atau role sendiri maupun membuat profil baru', async () => {
  const p1 = client('p1'), admin = client('admin');
  const ownProfile = doc(p1, 'users', 'p1');
  assert.deepEqual(await stored(ownProfile), profile());
  for (const update of [{ aktif: false }, { role: 'admin' }]) {
    await assertFails(updateDoc(ownProfile, update));
    assert.deepEqual(await stored(doc(admin, 'users', 'p1')), profile());
  }

  for (const [uid, role] of [['admin2', 'admin'], ['p3', 'petugas']]) {
    const target = doc(admin, 'users', uid);
    await assertMissing(target);
    await assertFails(setDoc(doc(p1, 'users', uid), profile(role)));
    await assertMissing(target);
  }
  await assertSucceeds(setDoc(doc(admin, 'users', 'p3'), profile()));
  assert.deepEqual(await stored(doc(admin, 'users', 'p3')), profile());
});

test('petugas aktif ditolak membuat rumah dengan payload valid dan mengubah rumah yang ada', async () => {
  const p1 = client('p1'), admin = client('admin');
  const newHouse = { ...house, kode: 'A002' };
  const changes = { alamat: 'Blok A No. 1' };
  const newRef = doc(admin, 'rumah', newHouse.kode);
  const existingRef = doc(admin, 'rumah', 'A001');
  await assertMissing(newRef);
  assert.deepEqual(await stored(doc(p1, 'rumah', 'A001')), house);

  await assertFails(setDoc(doc(p1, 'rumah', newHouse.kode), newHouse));
  await assertMissing(newRef);
  await assertFails(updateDoc(doc(p1, 'rumah', 'A001'), changes));
  assert.deepEqual(await stored(existingRef), house);

  await assertSucceeds(setDoc(newRef, newHouse));
  await assertSucceeds(updateDoc(existingRef, changes));
  assert.deepEqual(await stored(newRef), newHouse);
  assert.deepEqual(await stored(existingRef), { ...house, ...changes });
});

test('pencatatan ulang pembayaran batal menolak UID lain dan menerima UID sendiri', async () => {
  const p1 = client('p1'), p2 = client('p2'), admin = client('admin');
  await assertSucceeds(record(p1));
  await assertSucceeds(cancelRecorded(p1, 'p1', await stored(pay(admin))));
  const original = await stored(pay(admin));
  assert.equal(original.status, 'batal');
  assert.equal(original.petugasId, 'p1');

  const changes = { nominal: 4000, catatan: 'Pencatatan ulang' };
  await assertFails(record(p2, 'p2', { ...changes, petugasId: 'p1' }, { before: original }));
  assert.deepEqual(await stored(pay(admin)), original);

  await assertSucceeds(record(p2, 'p2', changes, { before: original }));
  const recorded = await stored(pay(admin));
  assert.deepEqual(recorded, { ...original, ...changes, status: 'valid', petugasId: 'p2',
    dibatalkanOleh: null, dibatalkanPada: null, dibuatPada: recorded.dibuatPada,
    auditTerakhirId: recorded.auditTerakhirId });
  assert.ok(recorded.dibuatPada.toMillis() >= original.dibatalkanPada.toMillis());
  assert.equal((await assertSucceeds(getDocsFromServer(collection(admin, 'pembayaran')))).size, 1);
});

for (const status of ['valid', 'batal']) {
  test(`penghapusan pembayaran ${status} ditolak untuk semua konteks klien uji`, async () => {
    const p1 = client('p1'), admin = client('admin');
    await assertSucceeds(record(p1));
    if (status === 'batal') await assertSucceeds(cancelRecorded(p1, 'p1', await stored(pay(admin))));
    const original = await stored(pay(admin));
    assert.equal(original.status, status);
    assert.equal(original.petugasId, 'p1');

    for (const db of [admin, p1, client('p2'), client('nonaktif'), client('belum-terdaftar'), client()]) {
      await assertFails(deleteDoc(pay(db)));
      assert.deepEqual(await stored(pay(admin)), original);
    }
  });
}

async function logCount(admin) {
  return (await assertSucceeds(getDocsFromServer(collection(admin, 'auditPembayaran')))).size;
}

async function assertEvent(admin, kind, uid, before) {
  const after = await stored(pay(admin));
  const entry = await stored(audit(admin, after.auditTerakhirId));
  assert.deepEqual(entry, {
    aktivitasId: after.auditTerakhirId, pembayaranId: id, rumahId: 'A001', periode: period,
    jenis: kind, aktorUid: uid, waktu: kind === 'dibatalkan' ? after.dibatalkanPada : after.dibuatPada,
    sebelum: before ? business(before) : null, sesudah: business(after)
  });
  assert.ok(entry.waktu instanceof Timestamp);
  return after;
}

test('audit menyimpan snapshot dan waktu untuk pembuatan, pembatalan pemilik/admin, dan pencatatan ulang', async () => {
  const p1 = client('p1'), p2 = client('p2'), admin = client('admin');
  await assertSucceeds(record(p1, 'p1', { catatan: 'Pertama' }));
  const original = await assertEvent(admin, 'dibuat', 'p1', null);
  const firstLog = await stored(audit(admin, original.auditTerakhirId));
  await assertSucceeds(cancelRecorded(p1, 'p1', original));
  const cancelled = await assertEvent(admin, 'dibatalkan', 'p1', original);
  await assertSucceeds(record(p2, 'p2', { nominal: 4200, catatan: 'Ulang' }, { before: cancelled }));
  const recorded = await assertEvent(admin, 'dicatat_ulang', 'p2', cancelled);
  await assertSucceeds(cancelRecorded(admin, 'admin', recorded));
  await assertEvent(admin, 'dibatalkan', 'admin', recorded);
  assert.equal(await logCount(admin), 4);
  assert.deepEqual(await stored(audit(admin, original.auditTerakhirId)), firstLog);
});

test('pembayaran tanpa audit dan audit tanpa perubahan pembayaran ditolak', async () => {
  const p1 = client('p1'), admin = client('admin');
  const changes = pair(p1, 'p1', payment());
  await assertFails(setDoc(changes.target, payment()));
  await assertFails(setDoc(changes.target, changes.data));
  await assertFails(setDoc(changes.log, changes.entry));
  await assertMissing(pay(admin));
  assert.equal(await logCount(admin), 0);

  await assertSucceeds(commit(p1, changes));
  const original = await stored(pay(admin));
  const cancel = pair(p1, 'p1', { ...business(original), ...cancellation('p1') }, { before: original, cancel: true });
  await assertFails(setDoc(cancel.log, cancel.entry));
  await assertFails(setDoc(cancel.target, cancel.data));
  assert.deepEqual(await stored(pay(admin)), original);
  await assertMissing(audit(admin, cancel.log.id));
  await assertSucceeds(commit(p1, cancel));
  const cancelled = await stored(pay(admin));
  const retry = pair(p1, 'p1', payment(), { before: cancelled });
  await assertFails(setDoc(retry.target, retry.data));
  assert.deepEqual(await stored(pay(admin)), cancelled);
  assert.equal(await logCount(admin), 2);
});

test('ID audit lama tidak dapat dipakai ulang atau ditimpa dalam batch', async () => {
  const p1 = client('p1'), admin = client('admin');
  await assertSucceeds(record(p1));
  const original = await stored(pay(admin));
  const oldId = original.auditTerakhirId;
  const oldLog = await stored(audit(admin, oldId));
  await assertSucceeds(cancelRecorded(p1, 'p1', original));
  const cancelled = await stored(pay(admin));
  const reused = pair(p1, 'p1', payment(), { before: cancelled, log: audit(p1, oldId) });
  await assertFails(setDoc(reused.target, reused.data));
  await assertFails(commit(p1, reused));
  assert.deepEqual(await stored(pay(admin)), cancelled);
  assert.deepEqual(await stored(audit(admin, oldId)), oldLog);
  assert.equal(await logCount(admin), 2);
  await assertSucceeds(record(p1, 'p1', {}, { before: cancelled }));
  assert.equal(await logCount(admin), 3);
});

test('log kedua untuk satu perubahan menggagalkan seluruh batch', async () => {
  const p1 = client('p1'), admin = client('admin');
  const first = pair(p1, 'p1', payment()), second = pair(p1, 'p1', payment());
  const batch = writeBatch(p1);
  first.write(batch);
  batch.set(second.log, second.entry);
  await assertFails(batch.commit());
  await assertMissing(pay(admin));
  await assertMissing(audit(admin, first.log.id));
  await assertMissing(audit(admin, second.log.id));
  await assertSucceeds(commit(p1, first));
  assert.equal(await logCount(admin), 1);
});

test('audit menolak pemalsuan metadata, snapshot, field tambahan, dan tipe tidak valid', async () => {
  const p1 = client('p1'), admin = client('admin');
  for (const mutate of [
    entry => { entry.aktivitasId = 'salah'; },
    entry => { entry.pembayaranId = `A002_${period}`; },
    entry => { entry.aktorUid = 'p2'; },
    entry => { entry.waktu = Timestamp.fromMillis(0); },
    entry => { entry.waktu = 'kemarin'; },
    entry => { entry.jenis = 'dicatat_ulang'; },
    entry => { entry.rumahId = 'A002'; },
    entry => { entry.periode = '2024-01-14'; },
    entry => { entry.sebelum = payment(); },
    entry => { entry.sesudah.nominal = 3000; },
    entry => { entry.sesudah.nominal = '3500'; },
    entry => { entry.sesudah.auditTerakhirId = entry.aktivitasId; },
    entry => { entry.sesudah = []; },
    entry => { entry.ekstra = true; },
    entry => { delete entry.waktu; }
  ]) {
    const changes = pair(p1, 'p1', payment());
    mutate(changes.entry);
    await assertFails(commit(p1, changes));
    await assertMissing(pay(admin));
    await assertMissing(audit(admin, changes.log.id));
  }
  for (const changes of [pair(p1, 'p1', payment(), { linkedId: 7 }),
    pair(p1, 'p1', payment(), { linkedId: 'salah' }), pair(p1, 'p1', payment('p1', { ekstra: true }))]) {
    await assertFails(commit(p1, changes));
    await assertMissing(pay(admin));
    await assertMissing(audit(admin, changes.log.id));
  }
  await assertSucceeds(record(p1));
  assert.equal(await logCount(admin), 1);
});

test('audit hanya dapat dibaca admin aktif dan tidak dapat diedit atau dihapus klien', async () => {
  const admin = client('admin');
  await assertSucceeds(record(client('p1')));
  const key = (await stored(pay(admin))).auditTerakhirId;
  const original = await stored(audit(admin, key));
  assert.equal(await logCount(admin), 1);
  for (const uid of ['p1', 'p2', 'nonaktif', 'belum-terdaftar', null]) {
    const db = client(uid);
    await assertFails(getDocFromServer(audit(db, key)));
    await assertFails(getDocsFromServer(collection(db, 'auditPembayaran')));
    await assertFails(getDocsFromServer(query(collection(db, 'auditPembayaran'), where('aktorUid', '==', 'p1'))));
  }
  for (const uid of ['admin', 'p1', 'p2', 'nonaktif', 'belum-terdaftar', null]) {
    const log = audit(client(uid), key);
    await assertFails(updateDoc(log, { jenis: 'dibatalkan' }));
    await assertFails(deleteDoc(log));
    assert.deepEqual(await stored(audit(admin, key)), original);
  }
  await env.withSecurityRulesDisabled(context => updateDoc(doc(context.firestore(), 'users', 'admin'), { aktif: false }));
  await assertFails(getDocFromServer(audit(admin, key)));
  await assertFails(getDocsFromServer(collection(admin, 'auditPembayaran')));
});

for (const status of ['valid', 'batal']) {
  test(`pembayaran lama ${status} dapat dibaca dan perubahan pertama wajib diaudit tanpa backfill`, async () => {
    const p1 = client('p1'), admin = client('admin');
    const time = Timestamp.fromMillis(1704643200000);
    const legacy = payment('p1', { dibuatPada: time, ...(status === 'batal' ? {
      status, dibatalkanOleh: 'p1', dibatalkanPada: time
    } : {}) });
    await env.withSecurityRulesDisabled(context => setDoc(pay(context.firestore()), legacy));
    assert.deepEqual(await stored(pay(p1)), legacy);
    assert.equal(await logCount(admin), 0);
    if (status === 'valid') {
      await assertFails(updateDoc(pay(p1), cancellation('p1')));
      assert.deepEqual(await stored(pay(admin)), legacy);
      await assertSucceeds(cancelRecorded(p1, 'p1', legacy));
      await assertEvent(admin, 'dibatalkan', 'p1', legacy);
    } else {
      await assertFails(setDoc(pay(p1), payment()));
      assert.deepEqual(await stored(pay(admin)), legacy);
      await assertSucceeds(record(p1, 'p1', {}, { before: legacy }));
      await assertEvent(admin, 'dicatat_ulang', 'p1', legacy);
    }
    assert.equal(await logCount(admin), 1);
  });
}

test('pembatalan dengan snapshot lama ditolak setelah pembayaran dicatat ulang', async () => {
  const p1 = client('p1'), admin = client('admin');
  await assertSucceeds(record(p1));
  const stale = await stored(pay(admin));
  await assertSucceeds(cancelRecorded(p1, 'p1', stale));
  const cancelled = await stored(pay(admin));
  await assertSucceeds(record(p1, 'p1', { catatan: 'Versi baru' }, { before: cancelled }));
  const fresh = await stored(pay(admin));
  const changes = pair(p1, 'p1', { ...business(fresh), ...cancellation('p1') }, { before: stale, cancel: true });
  await assertFails(commit(p1, changes));
  assert.deepEqual(await stored(pay(admin)), fresh);
  await assertMissing(audit(admin, changes.log.id));
  assert.equal(await logCount(admin), 3);
  await assertSucceeds(cancelRecorded(p1, 'p1', fresh));
  await assertEvent(admin, 'dibatalkan', 'p1', fresh);
});

test('pencatatan ulang menolak nominal nol/negatif dan rumah nonaktif tanpa perubahan parsial', async () => {
  const p1 = client('p1'), admin = client('admin');
  await assertSucceeds(record(p1));
  await assertSucceeds(cancelRecorded(p1, 'p1', await stored(pay(admin))));
  const cancelled = await stored(pay(admin));
  const houseRef = doc(admin, 'rumah', 'A001');
  const attempts = [0, -1, 3500];
  for (const nominal of attempts) {
    if (nominal > 0) await assertSucceeds(updateDoc(houseRef, { aktif: false }));
    const changes = pair(p1, 'p1', payment('p1', { nominal }), { before: cancelled });
    await assertFails(commit(p1, changes));
    assert.deepEqual(await stored(pay(admin)), cancelled);
    await assertMissing(audit(admin, changes.log.id));
  }
  assert.equal(await logCount(admin), 2);
  await assertSucceeds(updateDoc(houseRef, { aktif: true }));
  await assertSucceeds(record(p1, 'p1', {}, { before: cancelled }));
  await assertEvent(admin, 'dicatat_ulang', 'p1', cancelled);
});