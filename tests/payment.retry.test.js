import test from 'node:test';
import assert from 'node:assert/strict';
import { createPaymentAccess } from '../js/payment.js';

function fixture(code) {
  let attempts = 0, ids = 0;
  const writes = [];
  const access = createPaymentAccess({}, { currentUser: { uid: 'p1' } }, {
    collection: () => ({}),
    doc: (_db, _name, id) => ({ id: id ?? `log-${++ids}` }),
    serverTimestamp: () => Symbol('serverTimestamp'),
    async runTransaction(_db, callback, options) {
      assert.equal(options.maxAttempts, 1);
      attempts++;
      await callback({ get: async () => ({ data: () => undefined }), set: (ref, data) => writes.push([ref.id, data]) });
      if (attempts === 1 || code === 'always-aborted') {
        throw Object.assign(new Error('Commit ditolak atau belum terkonfirmasi'), { code: code === 'always-aborted' ? 'aborted' : code });
      }
    }
  });
  return { save: () => access.savePayment('p1', 'A001', '2024-01-07', 3500, ''), writes,
    counts: () => ({ attempts, ids }) };
}

test('retry konflik memakai ID log yang sama dan tidak menyalin timestamp lokal', async () => {
  const { save, writes, counts } = fixture('aborted');
  await save();
  assert.deepEqual(counts(), { attempts: 2, ids: 1 });
  for (const i of [0, 2]) {
    const [, payment] = writes[i], [key, log] = writes[i + 1];
    assert.equal(key, 'log-1');
    assert.equal(payment.auditTerakhirId, key);
    assert.equal(log.waktu, payment.dibuatPada);
    assert.equal(log.sesudah.dibuatPada, payment.dibuatPada);
  }
});

test('commit tidak pasti tidak diulang dan pengguna diminta memeriksa status', async () => {
  const { save, counts } = fixture('unavailable');
  await assert.rejects(save, /Periksa ulang status pembayaran dan muat ulang Riwayat/);
  assert.deepEqual(counts(), { attempts: 1, ids: 1 });
});

test('retry konflik dibatasi dan error terakhir diteruskan', async () => {
  const { save, counts } = fixture('always-aborted');
  await assert.rejects(save, { code: 'aborted' });
  assert.deepEqual(counts(), { attempts: 3, ids: 1 });
});