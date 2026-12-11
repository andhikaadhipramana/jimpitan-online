import assert from 'node:assert/strict';
import { Timestamp } from 'firebase/firestore';
import { isPeriod } from '../../js/period.js';

const shapes = {
  'pagination-43': { chains: [Array(7).fill(3), [...Array(6).fill(3), 2], [2]], sizes: [20, 20, 3] },
  'cache-107': { chains: [...Array.from({ length: 5 }, () => Array(7).fill(3)), [2]], sizes: [20, 20, 20, 20, 20, 7] }
};
const kinds = ['dibuat', 'dibatalkan', 'dicatat_ulang'];
const filterFields = ['jenis', 'rumahId', 'periode'];
const houseCodes = ['A001', 'B002', 'C003', 'D004', 'E005', 'F006'];
const baseDate = Date.UTC(2026, 10, 29);
const periodAt = i => new Date(baseDate - i * 7 * 86400000).toISOString().slice(0, 10);
const timestampAt = stage => Timestamp.fromMillis(Date.UTC(2026, 11, 1, 3, stage));
const pages = rows => Array.from({ length: Math.ceil(rows.length / 20) }, (_, i) => rows.slice(i * 20, (i + 1) * 20));
const schema = (obj, fields) => assert.deepEqual(Object.keys(obj).sort(), [...fields].sort());
const snapshotFields = ['rumahId', 'periode', 'nominal', 'petugasId', 'status', 'dibatalkanOleh', 'dibatalkanPada', 'catatan', 'dibuatPada'];
const logFields = ['aktivitasId', 'pembayaranId', 'rumahId', 'periode', 'jenis', 'aktorUid', 'waktu', 'sebelum', 'sesudah'];
const ordered = (a, b) => b.waktu.toMillis() - a.waktu.toMillis() || (a.aktivitasId < b.aktivitasId ? 1 : -1);

export function createFixture(name, adminUid, recorderUid) {
  assert(Object.hasOwn(shapes, name), 'Fixture harus pagination-43 atau cache-107');
  assert(adminUid && recorderUid && adminUid !== recorderUid, 'UID aktor fixture tidak valid');
  const { chains } = shapes[name];
  const logs = [], payments = [];
  const houses = chains.map((lengths, house) => {
    const kode = houseCodes[house];
    lengths.forEach((length, index) => {
      const periode = periodAt(index), pembayaranId = `${kode}_${periode}`;
      let sebelum = null, aktivitasId;
      for (let stage = 0; stage < length; stage++) {
        aktivitasId = `Uji11A${String(logs.length + 1).padStart(14, '0')}`;
        const waktu = timestampAt(stage), cancelled = stage === 1;
        const sesudah = cancelled
          ? { ...sebelum, status: 'batal', dibatalkanOleh: adminUid, dibatalkanPada: waktu }
          : { rumahId: kode, periode, nominal: 3500 + logs.length, petugasId: recorderUid, status: 'valid',
            dibatalkanOleh: null, dibatalkanPada: null, catatan: `Fixture 11A ${pembayaranId} ${stage ? 'ulang' : 'awal'}`, dibuatPada: waktu };
        logs.push({ aktivitasId, pembayaranId, rumahId: kode, periode, jenis: kinds[stage],
          aktorUid: cancelled ? adminUid : recorderUid, waktu, sebelum, sesudah });
        sebelum = sesudah;
      }
      payments.push({ id: pembayaranId, data: { ...sebelum, auditTerakhirId: aktivitasId } });
    });
    return { kode, namaKK: `Warga Fixture ${kode}`, alamat: `Lingkungan uji ${kode}`, periodeMulai: periodAt(6), aktif: true };
  });
  const rows = [...logs].sort(ordered);
  const unfilteredPages = pages(rows);
  const cases = [{}, { rumahId: 'A001' }, { rumahId: 'B002' }, { rumahId: 'Z999' }];
  const sample = { jenis: 'dibuat', rumahId: 'A001', periode: periodAt(0) };
  for (let mask = 1; mask < 8; mask++) {
    const filter = Object.fromEntries(filterFields.filter((_, i) => mask & (1 << i)).map(key => [key, sample[key]]));
    if (Object.keys(filter).length !== 1 || !('rumahId' in filter)) cases.push(filter);
  }
  const manifest = {
    fixture: name, count: rows.length, order: ['waktu DESC', 'document ID DESC'],
    rows: rows.map(({ aktivitasId, pembayaranId, jenis, waktu, sesudah }) => ({ aktivitasId, pembayaranId, jenis,
      waktu: waktu.toDate().toISOString(), catatan: sesudah.catatan, nominal: sesudah.nominal })),
    filters: cases.map(filter => {
      const matches = rows.filter(row => Object.entries(filter).every(([key, value]) => row[key] === value));
      return { filter, count: matches.length, pages: pages(matches).map(page => ({ ids: page.map(row => row.aktivitasId),
        firstCursor: page[0].aktivitasId, lastCursor: page.at(-1).aktivitasId })) };
    }),
    boundaries: unfilteredPages.slice(1).map((page, i) => ({ afterPage: i + 1,
      startAfter: unfilteredPages[i].at(-1).aktivitasId, lookahead: page[0].aktivitasId,
      endBefore: page[0].aktivitasId, sameTimestamp: unfilteredPages[i].at(-1).waktu.isEqual(page[0].waktu) })),
    cache: name === 'cache-107' ? { capacity: 5, forward: [1, 2, 3, 4, 5, 6], evicted: 1,
      backward: [5, 4, 3, 2, 1], hits: [5, 4, 3, 2], serverRead: { page: 1, backwards: true,
        endBefore: unfilteredPages[1][0].aktivitasId } } : null
  };
  return { logs, houses, payments, manifest };
}

export function validateFixture(name, fixture) {
  const { logs, houses, payments, manifest } = fixture;
  const lengths = shapes[name].sizes;
  assert.equal(logs.length, name === 'pagination-43' ? 43 : 107);
  assert.equal(manifest.count, logs.length);
  assert.equal(new Set(logs.map(row => row.aktivitasId)).size, logs.length);
  assert.equal(new Set(payments.map(row => row.id)).size, payments.length);
  const last = new Map();
  const houseMap = new Map(houses.map(item => [item.kode, item]));
  for (const [i, row] of logs.entries()) {
    schema(row, logFields);
    assert.match(row.aktivitasId, /^[A-Za-z0-9]{20}$/);
    assert.equal(Number(row.aktivitasId.slice(6)), i + 1);
    assert.equal(row.pembayaranId, `${row.rumahId}_${row.periode}`);
    assert(isPeriod(row.periode) && houseMap.get(row.rumahId)?.aktif && row.periode >= houseMap.get(row.rumahId).periodeMulai);
    assert(row.waktu instanceof Timestamp);
    const previous = last.get(row.pembayaranId);
    assert.deepEqual(row.sebelum, previous?.sesudah ?? null);
    assert.equal(row.jenis, !previous ? 'dibuat' : previous.sesudah.status === 'valid' ? 'dibatalkan' : 'dicatat_ulang');
    if (previous) assert(row.waktu.toMillis() > previous.waktu.toMillis());
    const after = row.sesudah;
    schema(after, snapshotFields);
    assert.equal(after.rumahId, row.rumahId);
    assert.equal(after.periode, row.periode);
    assert(Number.isSafeInteger(after.nominal) && after.nominal > 0 && after.nominal <= 1000000000);
    assert.equal(typeof after.catatan, 'string');
    assert(after.catatan.length <= 300 && after.petugasId && row.aktorUid);
    assert(after.dibuatPada instanceof Timestamp);
    if (row.jenis === 'dibatalkan') {
      assert.deepEqual(after, { ...row.sebelum, status: 'batal', dibatalkanOleh: row.aktorUid, dibatalkanPada: row.waktu });
    } else {
      assert.equal(after.status, 'valid');
      assert.equal(after.dibatalkanOleh, null);
      assert.equal(after.dibatalkanPada, null);
      assert.equal(after.petugasId, row.aktorUid);
      assert(after.dibuatPada.isEqual(row.waktu));
    }
    last.set(row.pembayaranId, row);
  }
  assert.equal(last.size, payments.length);
  for (const { id, data } of payments) {
    const finalLog = last.get(id);
    assert.deepEqual(data, { ...finalLog.sesudah, auditTerakhirId: finalLog.aktivitasId });
  }
  const rowsById = new Map(logs.map(row => [row.aktivitasId, row]));
  const sortedIds = manifest.rows.map(row => row.aktivitasId);
  assert.equal(new Set(sortedIds).size, logs.length);
  for (let i = 1; i < sortedIds.length; i++) {
    const a = rowsById.get(sortedIds[i - 1]), b = rowsById.get(sortedIds[i]);
    assert(a.waktu.toMillis() > b.waktu.toMillis() || (a.waktu.isEqual(b.waktu) && a.aktivitasId > b.aktivitasId));
  }
  assert.equal(new Set(manifest.filters.map(test => filterFields.map(key => Number(key in test.filter)).join(''))).size, 8);
  for (const { filter, pages: expectedPages, count } of manifest.filters) {
    const expectedIds = sortedIds.filter(id => Object.keys(filter).every(key => rowsById.get(id)[key] === filter[key]));
    assert.deepEqual(expectedPages.flatMap(page => page.ids), expectedIds);
    assert.equal(count, expectedIds.length);
    expectedPages.forEach(({ ids, firstCursor, lastCursor }, i) => {
      assert.deepEqual(ids, expectedIds.slice(i * 20, (i + 1) * 20));
      assert.equal(firstCursor, ids[0]);
      assert.equal(lastCursor, ids.at(-1));
    });
  }
  assert.deepEqual(manifest.filters[0].pages.map(page => page.ids.length), lengths);
  assert.equal(manifest.boundaries.length, lengths.length - 1);
  manifest.boundaries.forEach((boundary, i) => {
    const split = (i + 1) * 20, previous = sortedIds[split - 1], next = sortedIds[split];
    assert.deepEqual(boundary, { afterPage: i + 1, startAfter: previous, lookahead: next, endBefore: next,
      sameTimestamp: rowsById.get(previous).waktu.isEqual(rowsById.get(next).waktu) });
  });
  if (name === 'pagination-43') {
    assert(manifest.boundaries.every(boundary => boundary.sameTimestamp));
    assert.deepEqual(manifest.filters.slice(1, 4).map(test => test.pages.map(page => page.ids.length)), [[20, 1], [20], []]);
  } else {
    assert.deepEqual(manifest.cache.serverRead, { page: 1, backwards: true, endBefore: sortedIds[20] });
  }
  return manifest;
}