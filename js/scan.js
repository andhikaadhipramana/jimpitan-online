import { latestSunday, isPeriod, sundaysBetween, WEEKLY_AMOUNT } from './period.js';
import { $, button, node, notice, errorText, periodLabel, rupiah, loadScript } from './ui.js';

export function createScan({ db, action, getSession, isView }) {
  const form = $('payment-form');
  const period = form.elements.periode;
  const save = $('save-payment');
  const retry = $('retry-payment-check');
  let house, currentWeek, remaining, camera, cameraStart, cameraStop, cameraVersion = 0;
  let selection = 0, checkVersion = 0;

  function periodStatus(message, style = 'feedback') {
    const output = $('selected-status');
    output.className = style;
    output.textContent = message;
  }

  function reset() {
    selection++;
    house = null;
    $('selected').hidden = true;
    $('search-results').replaceChildren();
    $('search-form').reset();
    form.reset();
    save.disabled = true;
    retry.hidden = true;
  }

  async function stopCamera() {
    cameraVersion++;
    if (cameraStart) await cameraStart.catch(() => {});
    if (cameraStop) return cameraStop;
    const instance = camera;
    camera = null;
    cameraStop = (async () => {
      try {
        if (instance?.isScanning) await instance.stop();
      } finally {
        $('reader').replaceChildren();
        $('reader').hidden = true;
        $('camera-off').hidden = true;
      }
    })();
    try { await cameraStop; } finally { cameraStop = null; }
  }

  const validChoice = chosen => house && isPeriod(chosen) && chosen >= house.periodeMulai && chosen <= latestSunday();

  function showCurrent(record) {
    const status = $('current-status');
    const paid = record?.status === 'valid';
    status.textContent = paid ? `Sudah bayar · ${rupiah(record.nominal)}` : 'Belum bayar';
    status.className = `badge ${paid ? 'paid' : record?.status === 'batal' ? 'cancelled' : 'unpaid'}`;
    if (record?.status === 'batal') status.textContent = 'Batal · belum bayar';
  }

  async function checkPeriod() {
    const version = ++checkVersion;
    const chosen = period.value;
    const token = selection;
    save.disabled = true;
    retry.hidden = true;
    if (!validChoice(chosen)) {
      periodStatus('Pilih hari Minggu antara awal iuran rumah dan Minggu terakhir.', 'feedback error');
      return;
    }
    periodStatus('Memeriksa pembayaran…');
    const stillSelected = () => token === selection && version === checkVersion && period.value === chosen;
    let record;
    try { record = await db.getPayment(house.kode, chosen); }
    catch (error) {
      if (!stillSelected()) return;
      periodStatus(`Status pembayaran gagal diperiksa. ${errorText(error)} Pilih Coba periksa lagi.`, 'feedback error');
      retry.hidden = false;
      if (chosen === currentWeek) {
        $('current-status').className = 'badge';
        $('current-status').textContent = 'Status minggu ini belum diketahui.';
      }
      return;
    }
    if (!stillSelected()) return;
    if (chosen === currentWeek) showCurrent(record);
    const paid = record?.status === 'valid';
    periodStatus(paid ? 'Periode ini sudah dibayar; tidak bisa disimpan lagi.'
      : record?.status === 'batal' ? 'Catatan sebelumnya batal. Boleh dicatat ulang.' : 'Periode ini belum dibayar.',
    `badge ${paid ? 'paid' : record?.status === 'batal' ? 'cancelled' : 'unpaid'}`);
    save.disabled = paid;
  }

  async function selectHouse(code) {
    reset();
    const token = selection;
    const result = await db.getHouse(code);
    if (token !== selection || !isView('scan')) return;
    if (!result?.aktif) throw new Error('Rumah tidak ditemukan atau sudah nonaktif.');
    house = result;
    currentWeek = latestSunday();
    period.min = house.periodeMulai;
    period.max = currentWeek;
    period.value = currentWeek;
    form.elements.nominal.value = WEEKLY_AMOUNT;
    $('selected-name').textContent = `${house.kode} · ${house.namaKK}`;
    $('selected-address').textContent = house.alamat;
    $('current-period').textContent = `Minggu ini · ${periodLabel(currentWeek)}`;
    const status = $('current-status');
    status.textContent = 'Status minggu ini belum diperiksa.';
    status.className = 'badge';
    $('selected-status').textContent = '';
    $('arrears').replaceChildren();
    $('more-arrears').hidden = true;
    $('selected').hidden = false;
    $('selected-name').focus?.();
    remaining = sundaysBetween(house.periodeMulai, currentWeek).slice(1);
    await checkPeriod();
    if (token === selection) await loadArrears();
  }

  async function loadArrears() {
    const token = selection;
    const weeks = remaining.slice(0, 12);
    const more = $('more-arrears');
    const output = $('arrears');
    more.disabled = true;
    try {
      const records = await Promise.all(weeks.map(week => db.getPayment(house.kode, week)));
      if (token !== selection) return;
      output.querySelector('.muted')?.remove();
      remaining = remaining.slice(weeks.length);
      weeks.forEach((week, i) => {
        if (records[i]?.status === 'valid') return;
        output.append(button(periodLabel(week), action(async () => {
          period.value = week;
          await checkPeriod();
          period.focus();
        })));
      });
      if (!output.childElementCount) output.append(node('p', remaining.length
        ? 'Tidak ada tunggakan pada minggu yang sudah diperiksa.' : 'Tidak ada tunggakan.', 'muted'));
      more.hidden = !remaining.length;
    } catch (error) {
      if (token !== selection) return;
      more.hidden = !remaining.length;
      throw error;
    } finally { if (token === selection) more.disabled = false; }
  }

  $('camera-on').addEventListener('click', action(async () => {
    if (camera || cameraStart || cameraStop) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Kamera memerlukan localhost atau HTTPS. Gunakan pencarian manual jika perlu.');
    }
    reset();
    const version = ++cameraVersion;
    let consumed = false;
    cameraStart = (async () => {
      const Html5Qrcode = await loadScript('https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js', 'Html5Qrcode');
      if (!isView('scan') || version !== cameraVersion) return;
      $('reader').hidden = false;
      $('camera-off').hidden = false;
      camera = new Html5Qrcode('reader', { formatsToSupport: [globalThis.Html5QrcodeSupportedFormats.QR_CODE] });
      await camera.start({ facingMode: 'environment' }, { fps: 10 }, async decoded => {
        if (consumed || !isView('scan') || version !== cameraVersion) return;
        consumed = true;
        const code = decoded.trim();
        try {
          const stopped = stopCamera();
          const stopVersion = cameraVersion;
          await stopped;
          if (!isView('scan') || stopVersion !== cameraVersion) return;
          if (!/^[A-Z][A-Z0-9]{2,15}$/.test(code)) throw new Error('QR bukan kode rumah Jimpitan Online.');
          await selectHouse(code);
        } catch (error) { if (isView('scan')) notice(errorText(error), 'unpaid'); }
      }, () => {});
    })();
    try { await cameraStart; } catch {
      if (version !== cameraVersion) return;
      camera = null;
      $('reader').replaceChildren();
      $('reader').hidden = true;
      $('camera-off').hidden = true;
      throw new Error('Kamera gagal dibuka. Periksa izin kamera atau gunakan pencarian manual.');
    } finally { cameraStart = null; }
  }));
  $('camera-off').addEventListener('click', action(stopCamera));
  $('search-form').addEventListener('submit', action(async event => {
    const keyword = event.currentTarget.elements.keyword.value.trim().toLocaleLowerCase('id');
    if (!keyword) throw new Error('Isi kode atau nama kepala keluarga.');
    await stopCamera();
    if (!isView('scan')) return;
    reset();
    $('search-form').elements.keyword.value = keyword;
    const token = selection;
    const output = $('search-results');
    output.replaceChildren(node('p', 'Mencari rumah…', 'feedback'));
    let houses;
    try { houses = await db.listHouses(); }
    catch (error) {
      if (token === selection) output.replaceChildren(node('p', `Pencarian gagal. ${errorText(error)}`, 'feedback error'));
      return;
    }
    const matches = houses.filter(item => item.aktif &&
      (item.kode.toLowerCase().includes(keyword) || item.namaKK.toLocaleLowerCase('id').includes(keyword)));
    if (token !== selection) return;
    output.replaceChildren(...matches.map(item => button(`${item.kode} · ${item.namaKK}`, action(() => selectHouse(item.kode)))));
    if (!matches.length) output.append(node('p', 'Tidak ada rumah aktif yang cocok.', 'empty-state'));
  }));
  period.addEventListener('change', action(() => checkPeriod()));
  retry.addEventListener('click', action(checkPeriod));
  $('more-arrears').addEventListener('click', action(loadArrears));
  form.addEventListener('submit', action(async () => {
    if (!house || save.disabled) return;
    const chosen = period.value;
    const nominal = form.elements.nominal.valueAsNumber;
    if (!validChoice(chosen)) throw new Error('Periode tidak valid.');
    if (!Number.isInteger(nominal) || nominal < 1 || nominal > 1000000000) throw new Error('Isi nominal rupiah yang valid.');
    const { kode } = house;
    const token = selection;
    save.disabled = true;
    try {
      await db.savePayment(getSession().uid, kode, chosen, nominal, form.elements.catatan.value.trim());
    } catch (error) {
      if (token === selection) await checkPeriod().catch(() => {});
      throw error;
    }
    if (token === selection) {
      reset();
      notice(`${kode} · ${periodLabel(chosen)} · ${rupiah(nominal)} berhasil dicatat. Siap scan rumah berikutnya.`, 'good');
      $('camera-on').focus();
    }
  }));

  return { leave: () => { reset(); return stopCamera(); } };
}