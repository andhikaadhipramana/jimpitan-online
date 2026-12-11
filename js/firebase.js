import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { connectAuthEmulator, getAuth } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getFirestore, collection, doc, getDocFromServer, getDocsFromServer, query, where,
  connectFirestoreEmulator, runTransaction, updateDoc, serverTimestamp, orderBy, startAfter, endBefore, limit, limitToLast
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { firebaseConfig, useEmulators } from './firebase-environment.js';
import { createPaymentAccess } from './payment.js';
import { createAuditAccess } from './audit-data.js';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
export { onSnapshot } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
const db = getFirestore(app);
if (useEmulators) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099');
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

const ref = (name, id) => doc(db, name, id);
const paymentRef = (house, period) => ref('pembayaran', `${house}_${period}`);
const value = snap => snap.exists() ? { ...snap.data(), id: snap.id } : null;
async function list(name, ...filters) {
  return (await getDocsFromServer(query(collection(db, name), ...filters))).docs.map(value);
}

export const userRef = uid => ref('users', uid);
export const getUser = async uid => value(await getDocFromServer(userRef(uid)));
export const getHouse = async code => value(await getDocFromServer(ref('rumah', code)));
export const listHouses = async () => (await list('rumah')).sort((a, b) => a.kode.localeCompare(b.kode));
export const listUsers = () => list('users');
export const getPayment = async (code, period) => value(await getDocFromServer(paymentRef(code, period)));
export const listPeriod = period => list('pembayaran', where('periode', '==', period));
export const listHistory = uid => uid ? list('pembayaran', where('petugasId', '==', uid)) : list('pembayaran');
export const listAuditPage = createAuditAccess(db, {
  collection, query, where, orderBy, startAfter, endBefore, limit, limitToLast, getDocsFromServer
});

export const { savePayment, cancelPayment } = createPaymentAccess(db, auth, {
  collection, doc, runTransaction, serverTimestamp
});

function createOnly(target, data, duplicateMessage) {
  return runTransaction(db, async transaction => {
    if ((await transaction.get(target)).exists()) throw new Error(duplicateMessage);
    transaction.set(target, data);
  });
}

export function saveHouse(data, editing) {
  const target = ref('rumah', data.kode);
  return editing ? updateDoc(target, data) : createOnly(target, data, 'Kode rumah sudah digunakan.');
}

export function seedHouses(houses, period) {
  return runTransaction(db, async transaction => {
    const targets = houses.map(house => ref('rumah', house.kode));
    const snapshots = await Promise.all(targets.map(target => transaction.get(target)));
    let inserted = 0;
    snapshots.forEach((snap, i) => {
      if (!snap.exists()) {
        transaction.set(targets[i], { ...houses[i], periodeMulai: period });
        inserted++;
      }
    });
    return inserted;
  });
}

export const addOfficer = (uid, nama) => createOnly(userRef(uid), { nama, role: 'petugas', aktif: true }, 'Profil UID sudah ada.');
export const setOfficerActive = (uid, aktif) => updateDoc(userRef(uid), { aktif });