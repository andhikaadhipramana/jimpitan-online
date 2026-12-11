import * as db from './firebase.js';
import { latestSunday, isPeriod } from './period.js';
import { contohRumah } from './seed.js';
import { $, node, button, table, notice, periodLabel, rupiah, loadScript, errorText } from './ui.js';
import { buildReport } from './report-data.js';

const headers = ['Kode rumah', 'Nama KK', 'Alamat', 'Status', 'Nominal', 'Tanggal bayar', 'Petugas'];
const codePattern = /^[A-Z][A-Z0-9]{2,15}$/;
const qrLink = 'https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm';
const validPeriod = value => isPeriod(value) && value <= latestSunday();

async function qr(code) {
  const { default: QRCode } = await import(qrLink);
  return QRCode.toDataURL(code, { width: 320, margin: 4, errorCorrectionLevel: 'M' });
}

export function createAdmin({ action, isView, getSession, rememberProfiles }) {
  const houseForm = $('house-form');
  const reportForm = $('report-form');
  const reportDate = reportForm.elements.periode;
  let editing = false, report, loadVersion = 0;

  function resetHouse() {
    editing = false;
    houseForm.reset();
    houseForm.elements.kode.readOnly = false;
    houseForm.elements.periodeMulai.max = latestSunday();
    houseForm.elements.periodeMulai.value = latestSunday();
    $('house-form-title').textContent = 'Tambah rumah';
  }

  function editHouse(item) {
    editing = true;
    for (const field of ['kode', 'namaKK', 'alamat', 'periodeMulai']) houseForm.elements[field].value = item[field];
    houseForm.elements.aktif.checked = item.aktif;
    houseForm.elements.kode.readOnly = true;
    $('house-form-title').textContent = `Edit ${item.kode}`;
    houseForm.elements.namaKK.focus();
  }

  async function houses() {
    const output = $('house-list');
    output.replaceChildren(node('p', 'Memuat daftar rumah…', 'feedback'));
    let list;
    try { list = await db.listHouses(); }
    catch (error) { if (isView('houses')) output.replaceChildren(); throw error; }
    if (!isView('houses')) return;
    output.replaceChildren(...list.map(item => {
      const article = node('article', undefined, 'item');
      const controls = node('div', undefined, 'actions');
      const heading = node('div', undefined, 'record-line');
      heading.append(node('strong', `${item.kode} · ${item.namaKK}`),
        node('span', item.aktif ? 'Aktif' : 'Nonaktif', `badge ${item.aktif ? 'active' : 'inactive'}`));
      article.append(heading, node('p', item.alamat, 'muted'), node('p', `Mulai iuran ${periodLabel(item.periodeMulai)}`, 'muted'), controls);
      controls.append(button('Edit', action(() => editHouse(item))), button('Unduh QR', action(async () => {
        const link = node('a');
        link.href = await qr(item.kode);
        if (!isView('houses')) return;
        link.download = `QR-${item.kode}.png`;
        link.click();
      })));
      return article;
    }));
    if (!list.length) output.append(node('p', 'Belum ada rumah. Tambah rumah atau isi data contoh.', 'empty-state'));
  }

  async function officers() {
    const actor = getSession();
    const output = $('officer-list');
    output.replaceChildren(node('p', 'Memuat daftar petugas…', 'feedback'));
    let users;
    try { users = await db.listUsers(); }
    catch (error) { if (isView('officers')) output.replaceChildren(); throw error; }
    if (actor !== getSession() || !isView('officers')) return;
    rememberProfiles(users);
    const list = users.filter(user => user.role === 'petugas').sort((a, b) => a.nama.localeCompare(b.nama));
    output.replaceChildren(...list.map(item => {
      const article = node('article', undefined, 'item');
      const heading = node('div', undefined, 'record-line');
      heading.append(node('strong', item.nama), node('span', item.aktif ? 'Aktif' : 'Nonaktif', `badge ${item.aktif ? 'active' : 'inactive'}`));
      article.append(heading, node('p', `UID ${item.id}`, 'muted'),
        button(item.aktif ? 'Nonaktifkan' : 'Aktifkan', action(async event => {
          const control = event.currentTarget;
          control.disabled = true;
          try {
            await db.setOfficerActive(item.id, !item.aktif);
            await officers();
          } finally { control.disabled = false; }
        }), item.aktif ? 'danger' : 'secondary'));
      return article;
    }));
    if (!list.length) output.append(node('p', 'Belum ada profil petugas.', 'empty-state'));
  }

  function clearReport(message = '', style = '') {
    loadVersion++;
    report = null;
    $('export').disabled = true;
    $('report-summary').textContent = message;
    $('report-summary').className = style;
    $('report-results').hidden = true;
    $('report-warning').hidden = true;
    $('report-warning').textContent = '';
    $('report-table').replaceChildren();
    $('officer-summary').replaceChildren();
  }

  async function loadReport() {
    const actor = getSession();
    const period = reportDate.value;
    clearReport();
    if (!validPeriod(period)) {
      $('report-summary').className = 'feedback error';
      $('report-summary').textContent = 'Pilih tanggal hari Minggu yang tidak melebihi periode sekarang.';
      return;
    }
    const version = loadVersion;
    $('report-summary').textContent = 'Memuat rekap…';
    $('report-summary').className = 'feedback';
    let data;
    try { data = await Promise.all([db.listHouses(), db.listPeriod(period), db.listUsers()]); }
    catch (error) {
      if (version !== loadVersion || !isView('report')) return;
      clearReport(`Rekap gagal dimuat. ${errorText(error)}`, 'feedback error');
      return;
    }
    if (actor !== getSession() || !isView('report') || version !== loadVersion) return;
    rememberProfiles(data[2]);
    report = buildReport(period, ...data);
    const { rows, groupRows, paidCount, unpaidCount, total, warning } = report;
    $('report-summary').className = '';
    $('report-summary').replaceChildren(node('strong', `Periode ${periodLabel(report.period)}`, 'report-period'),
      node('span', `${rows.length} rumah · WIB`));
    $('report-total').textContent = rupiah(total);
    $('report-paid').textContent = `${paidCount} rumah`;
    $('report-unpaid').textContent = `${unpaidCount} rumah`;
    $('report-warning').textContent = warning;
    $('report-warning').hidden = !warning;
    $('report-table').replaceChildren(rows.length ? table(headers, rows.map(row => [
      ...row.slice(0, 3), node('span', row[3], `badge ${row[3] === 'Sudah bayar' ? 'paid' : 'unpaid'}`), rupiah(row[4]), ...row.slice(5)
    ]), [4]) : node('p', 'Tidak ada rumah untuk periode ini.', 'empty-state'));
    $('report-scroll-hint').hidden = !rows.length;
    $('report-table').tabIndex = rows.length ? 0 : -1;
    $('officer-summary').replaceChildren(groupRows.length
      ? table(['Nama petugas', 'Jumlah pembayaran', 'Total'], groupRows.map(([name, count, amount]) => [name, count, rupiah(amount)]), [1, 2])
      : node('p', 'Belum ada pembayaran valid.', 'empty-state'));
    $('officer-summary').tabIndex = groupRows.length ? 0 : -1;
    $('report-results').hidden = false;
    $('export').disabled = false;
  }

  reportDate.addEventListener('change', () => clearReport('Tekan Tampilkan untuk memuat periode pilihan.'));
  reportForm.addEventListener('submit', action(loadReport));
  $('export').addEventListener('click', action(async () => {
    const data = report;
    if (!data) return;
    const xlsx = await loadScript('https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js', 'XLSX');
    if (data !== report || !isView('report')) return;
    const book = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([headers, ...data.rows]), 'Rekap');
    xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([['Petugas', 'Jumlah pembayaran', 'Total'], ...data.groupRows]), 'Per petugas');
    xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([['Keterangan', 'Nilai'], ...data.summaryRows]), 'Ringkasan');
    xlsx.writeFile(book, `jimpitan-${data.period}.xlsx`);
  }));

  $('reset-house').addEventListener('click', resetHouse);
  houseForm.addEventListener('submit', action(async () => {
    const fields = houseForm.elements;
    const data = {
      kode: fields.kode.value.trim(), namaKK: fields.namaKK.value.trim(), alamat: fields.alamat.value.trim(),
      aktif: fields.aktif.checked, periodeMulai: fields.periodeMulai.value
    };
    if (!codePattern.test(data.kode) || !data.namaKK || !data.alamat || !validPeriod(data.periodeMulai)) {
      throw new Error('Periksa kode, nama, alamat, dan tanggal hari Minggu pertama iuran.');
    }
    await db.saveHouse(data, editing);
    if (!isView('houses')) return;
    resetHouse();
    await houses();
    if (isView('houses')) notice(`Data ${data.kode} tersimpan.`, 'good');
  }));
  $('seed-houses').addEventListener('click', action(async () => {
    const period = houseForm.elements.periodeMulai.value;
    if (!validPeriod(period)) throw new Error('Isi Minggu pertama ditagih pada formulir rumah sebelum mengisi contoh.');
    if (!window.confirm(`Tambahkan rumah contoh mulai ${periodLabel(period)}? Kode yang sudah ada tidak diubah.`)) return;
    const count = await db.seedHouses(contohRumah, period);
    if (!isView('houses')) return;
    await houses();
    if (isView('houses')) notice(`${count} rumah contoh ditambahkan.`, 'good');
  }));
  $('print-qr').addEventListener('click', action(async () => {
    const list = await db.listHouses();
    if (!list.length) throw new Error('Belum ada rumah untuk dicetak.');
    const cards = await Promise.all(list.map(async item => {
      const image = node('img');
      image.src = await qr(item.kode);
      image.alt = `QR ${item.kode}`;
      await image.decode();
      const figure = node('figure');
      figure.append(image, node('figcaption', `${item.kode} · ${item.namaKK}${item.aktif ? '' : ' (nonaktif)'}`));
      return figure;
    }));
    if (!isView('houses')) return;
    const sheets = [];
    for (let i = 0; i < cards.length; i += 15) {
      const sheet = node('div', undefined, 'print-sheet');
      sheet.append(...cards.slice(i, i + 15));
      sheets.push(sheet);
    }
    $('print-area').replaceChildren(...sheets);
    window.print();
  }));

  const officerForm = $('officer-form');
  officerForm.addEventListener('submit', action(async () => {
    const uid = officerForm.elements.uid.value.trim();
    const name = officerForm.elements.nama.value.trim();
    if (!uid || /[\s/]/.test(uid) || uid === '.' || uid === '..' || !name) throw new Error('Isi UID dari Authentication dan nama petugas.');
    await db.addOfficer(uid, name);
    if (!isView('officers')) return;
    officerForm.reset();
    await officers();
    if (isView('officers')) notice('Profil petugas sudah dibuat dan aktif.', 'good');
  }));

  return {
    report: () => { reportDate.max = latestSunday(); reportDate.value ||= latestSunday(); return loadReport(); },
    houses: () => { resetHouse(); return houses(); }, officers,
    leaveReport: clearReport,
    reset: () => {
      clearReport();
      reportDate.value = '';
      resetHouse();
      officerForm.reset();
      for (const id of ['house-list', 'officer-list', 'print-area']) $(id).replaceChildren();
    }
  };
}