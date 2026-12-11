import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createScan } from '../js/scan.js';
import { buildReport } from '../js/report-data.js';
import { latestSunday } from '../js/period.js';
import { firebaseConfig as example } from '../js/firebase-config.example.js';
import { requireIsolatedEmulator } from './isolated-emulator.js';

test('konfigurasi publik kosong; konfigurasi pribadi hilang atau kosong menampilkan setup tanpa SDK', async () => {
  assert.ok(Object.values(example).every(value => value === ''));
  const environment = new URL('../js/firebase-environment.js', import.meta.url);
  for (const mode of ['missing', 'empty']) {
    const status = {};
    const hooks = registerHooks({ resolve(specifier, context, next) {
      if (specifier === './firebase-config.local.js') {
        if (mode === 'missing') throw new Error('Berkas konfigurasi tidak tersedia');
        return { url: 'data:text/javascript,export const firebaseConfig = {}', shortCircuit: true };
      }
      if (specifier === './firebase-environment.js') return next(`${environment.href}?test=${mode}`, context);
      assert.notEqual(specifier, './firebase.js', 'SDK tidak boleh dimuat');
      return next(specifier, context);
    } });
    globalThis.window = { location: { search: '', hostname: 'localhost' } };
    globalThis.document = { getElementById: id => { assert.equal(id, 'notice'); return status; } };
    try {
      await import(`../js/app.js?test=${mode}`);
      assert.match(status.textContent, /belum tersedia atau tidak lengkap.*emulator=1/);
    } finally {
      hooks.deregister();
      delete globalThis.window;
      delete globalThis.document;
    }
  }
});

test('guard fail-closed untuk proyek, Firestore, Auth, dan Hub pengujian', () => {
  const env = { GCLOUD_PROJECT: 'demo-jimpitan-audit-test', FIRESTORE_EMULATOR_HOST: '127.0.0.1:18080', FIREBASE_EMULATOR_HUB: '127.0.0.1:14400' };
  const payments = { ...env, FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:19099' };
  requireIsolatedEmulator(env);
  requireIsolatedEmulator(payments, { auth: true });
  for (const override of [{ GCLOUD_PROJECT: 'demo-jimpitan' }, { GCLOUD_PROJECT: 'production' },
    { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' }, { FIRESTORE_EMULATOR_HOST: 'example.test:18080' },
    { FIREBASE_EMULATOR_HUB: '127.0.0.1:4400' }, { FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' },
    { FIREBASE_PROJECT: 'production' }, { FIREBASE_CONFIG: '{"projectId":"production"}' }, { FIREBASE_CONFIG: 'invalid' }]) {
    assert.throws(() => requireIsolatedEmulator({ ...payments, ...override }, { auth: true }), /terisolasi/);
  }
  assert.throws(() => requireIsolatedEmulator({}), /terisolasi/);
  assert.throws(() => requireIsolatedEmulator(env, { auth: true }), /terisolasi/);
});

test('Rekap dan ringkasan Excel memakai jumlah dan total yang sama, terpisah dari pembayaran tanpa rumah', () => {
  const period = '2026-12-06';
  const house = (kode, aktif) => ({ kode, aktif, periodeMulai: period });
  const payment = (rumahId, nominal, status = 'valid') => ({ rumahId, nominal, status, petugasId: 'p1' });
  const report = buildReport(period, [house('A001', true), house('A002', true), house('A003', false)],
    [payment('A001', 3500), payment('A002', 4000, 'batal'), payment('A003', 500), payment('B001', 7500), payment('B002', 9000, 'batal')],
    [{ id: 'p1', nama: 'Petugas' }]);
  assert.deepEqual(report.rows.map(row => [row[3], row[4]]), [['Sudah bayar', 3500], ['Belum bayar', 0], ['Sudah bayar', 500]]);
  assert.deepEqual([report.paidCount, report.unpaidCount, report.total], [2, 1, 4000]);
  assert.deepEqual(report.groupRows, [['Petugas', 2, 4000]]);
  assert.match(report.warning, /1 pembayaran valid.*7\.500/);
  assert.deepEqual(report.summaryRows.slice(1, 6).map(row => row[1]), [2, 1, 4000, 1, 7500]);
  assert.equal(buildReport(period, [], [], []).warning, '');
});

test('Scan tidak mengizinkan simpan saat cek gagal; retry pada periode yang sama memulihkan status', async () => {
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, {
      handlers: {}, elements: {}, reset() {}, replaceChildren(child) { this.child = child; },
      append(child) { this.child = child; }, querySelector() { return null; }, childElementCount: 0,
      addEventListener(name, handler) { this.handlers[name] = handler; }
    });
    return elements.get(id);
  };
  const period = get('period');
  const form = get('payment-form');
  form.elements = { periode: period, nominal: {}, catatan: {} };
  get('search-form').elements.keyword = { value: 'A001' };
  globalThis.document = { getElementById: get, createElement: get };
  let checks = 0;
  const house = { kode: 'A001', aktif: true, periodeMulai: latestSunday() };
  const db = { listHouses: async () => [house], getHouse: async () => house, getPayment: async () => {
    if (++checks === 1) throw Object.assign(new Error('offline'), { code: 'unavailable' });
    return null;
  } };
  try {
    createScan({ db, action: handler => handler, isView: () => true, getSession: () => ({ uid: 'p1' }) });
    await get('search-form').handlers.submit({ currentTarget: get('search-form') });
    await get('search-results').child.handlers.click();
    assert.equal(get('save-payment').disabled, true);
    assert.equal(get('retry-payment-check').hidden, false);
    assert.match(get('selected-status').textContent, /gagal diperiksa/);
    assert.match(get('current-status').textContent, /belum diketahui/);
    await get('retry-payment-check').handlers.click();
    assert.equal(get('save-payment').disabled, false);
    assert.equal(get('retry-payment-check').hidden, true);
    assert.match(get('selected-status').textContent, /belum dibayar/);
  } finally { delete globalThis.document; }
});