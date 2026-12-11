import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPeriod, latestSunday, sundaysBetween, WEEKLY_AMOUNT } from '../js/period.js';

test('Minggu berganti tepat tengah malam WIB; Senin masih memakai Minggu terakhir', () => {
  assert.equal(latestSunday(new Date('2026-12-12T16:59:59Z')), '2026-12-06');
  assert.equal(latestSunday(new Date('2026-12-12T17:00:00Z')), '2026-12-13');
  assert.equal(latestSunday(new Date('2026-12-14T02:00:00Z')), '2026-12-13');
});

test('periode valid adalah tanggal kalender yang benar dan jatuh pada hari Minggu', () => {
  assert.equal(isPeriod('2026-12-13'), true);
  for (const value of ['2026-12-14', '2026-02-29', '2026-4-05', '2026-13-01', '', null]) {
    assert.equal(isPeriod(value), false, String(value));
  }
});

test('minggu diurutkan terbaru dahulu, inklusif, termasuk lintas tahun', () => {
  assert.deepEqual(sundaysBetween('2026-12-27', '2027-01-10'), ['2027-01-10', '2027-01-03', '2026-12-27']);
  assert.deepEqual(sundaysBetween('2027-01-10', '2026-12-27'), []);
  assert.equal(WEEKLY_AMOUNT, 3500);
});