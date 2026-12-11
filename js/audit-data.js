import { isPeriod } from './period.js';

export const AUDIT_PAGE_SIZE = 20;
export const AUDIT_LABELS = Object.freeze({ dibuat: 'Dibuat', dibatalkan: 'Dibatalkan', dicatat_ulang: 'Dicatat ulang' });

export function normalizeAuditFilters({ jenis = '', rumahId = '', periode = '' } = {}) {
  rumahId = rumahId.trim().toUpperCase();
  if (jenis && !Object.hasOwn(AUDIT_LABELS, jenis)) throw new Error('Jenis aktivitas tidak dikenal.');
  if (rumahId && !/^[A-Z][A-Z0-9]{2,15}$/.test(rumahId)) throw new Error('Masukkan kode rumah yang valid, misalnya A001.');
  if (periode && !isPeriod(periode)) throw new Error('Pilih tanggal periode iuran yang jatuh pada hari Minggu.');
  return { jenis, rumahId, periode };
}

export function createAuditAccess(db, { collection, query, where, orderBy, startAfter, endBefore, limit, limitToLast, getDocsFromServer }) {
  return async function listAuditPage({ filters, cursor = null, backwards = false } = {}) {
    const constraints = Object.entries(normalizeAuditFilters(filters))
      .filter(([, value]) => value).map(([field, value]) => where(field, '==', value));
    constraints.push(orderBy('waktu', 'desc'));
    if (cursor) constraints.push(backwards ? endBefore(cursor) : startAfter(cursor));
    constraints.push(backwards ? limitToLast(AUDIT_PAGE_SIZE + 1) : limit(AUDIT_PAGE_SIZE + 1));
    const { docs } = await getDocsFromServer(query(collection(db, 'auditPembayaran'), ...constraints));
    const extra = docs.length > AUDIT_PAGE_SIZE;
    const shown = backwards ? docs.slice(-AUDIT_PAGE_SIZE) : docs.slice(0, AUDIT_PAGE_SIZE);
    return {
      items: shown.map(doc => ({ ...doc.data(), id: doc.id })),
      firstCursor: shown[0] ?? null,
      nextCursor: shown.at(-1) ?? null,
      hasPrevious: backwards ? extra : Boolean(cursor),
      hasNext: backwards ? shown.length > 0 : extra
    };
  };
}

// Retained only while the audit view is active. Rejected lookups can be retried.
export function createActorLookup(getUser) {
  const lookups = new Map();
  return uid => {
    if (typeof uid !== 'string' || !uid || uid.includes('/') || uid === '.' || uid === '..') return Promise.resolve(null);
    if (!lookups.has(uid)) {
      lookups.set(uid, Promise.resolve().then(() => getUser(uid)).then(profile =>
        typeof profile?.nama === 'string' ? profile.nama.trim() || null : null
      ).catch(() => { lookups.delete(uid); return null; }));
    }
    return lookups.get(uid);
  };
}