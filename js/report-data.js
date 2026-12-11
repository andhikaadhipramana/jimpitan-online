import { dateTime, rupiah } from './ui.js';

export function buildReport(period, allHouses, payments, users) {
  const names = new Map(users.map(item => [item.id, item.nama]));
  const paid = new Map(payments.filter(item => item.status === 'valid').map(item => [item.rumahId, item]));
  const knownHouses = new Set(allHouses.map(item => item.kode));
  const excluded = [...paid.values()].filter(item => !knownHouses.has(item.rumahId));
  const excludedTotal = excluded.reduce((sum, item) => sum + item.nominal, 0);
  const housesForPeriod = allHouses.filter(item => (item.aktif && item.periodeMulai <= period) || paid.has(item.kode));
  const groups = new Map();
  let total = 0, paidCount = 0;
  const rows = housesForPeriod.map(item => {
    const payment = paid.get(item.kode);
    const name = payment ? names.get(payment.petugasId) || payment.petugasId : '';
    if (payment) {
      const group = groups.get(payment.petugasId) || { name, count: 0, total: 0 };
      group.count++;
      group.total += payment.nominal;
      total += payment.nominal;
      paidCount++;
      groups.set(payment.petugasId, group);
    }
    return [item.kode, item.namaKK, item.alamat, payment ? 'Sudah bayar' : 'Belum bayar', payment?.nominal ?? 0,
      dateTime(payment?.dibuatPada), name];
  });
  const groupRows = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name)).map(group => [group.name, group.count, group.total]);
  const unpaidCount = rows.length - paidCount;
  const warning = excluded.length
    ? `${excluded.length} pembayaran valid tanpa rumah yang cocok tidak masuk tabel, rekap petugas, atau total penerimaan. Nominal tidak tercakup: ${rupiah(excludedTotal)}.` : '';
  const summaryRows = [['Periode', period], ['Sudah bayar', paidCount], ['Belum bayar', unpaidCount],
    ['Total penerimaan tercakup', total], ['Pembayaran valid tanpa rumah', excluded.length], ['Nominal tidak tercakup', excludedTotal]];
  if (warning) summaryRows.push(['Peringatan', warning]);
  return { period, rows, groupRows, paidCount, unpaidCount, total, warning, summaryRows };
}