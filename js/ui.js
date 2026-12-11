export const $ = id => document.getElementById(id);

export function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export function button(text, onClick, className = 'secondary') {
  const element = node('button', text, className);
  element.type = 'button';
  element.addEventListener('click', onClick);
  return element;
}

export function table(headers, rows, numeric = []) {
  const result = node('table');
  const heading = result.createTHead().insertRow();
  headers.forEach((title, index) => {
    const th = node('th', title, numeric.includes(index) ? 'numeric' : undefined);
    th.scope = 'col';
    heading.append(th);
  });
  const body = result.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const [index, cell] of row.entries()) {
      const td = tr.insertCell();
      if (numeric.includes(index)) td.className = 'numeric';
      if (cell instanceof Node) td.append(cell);
      else td.textContent = cell;
    }
  }
  return result;
}

export function notice(text = '', kind = '') {
  $('notice').textContent = text;
  $('notice').className = kind;
  $('notice').hidden = !text;
}

export function errorText(error) {
  return ({
    'auth/invalid-credential': 'Email atau kata sandi tidak cocok.',
    'auth/invalid-login-credentials': 'Email atau kata sandi tidak cocok.',
    'auth/user-disabled': 'Akun ini nonaktif.',
    'auth/network-request-failed': 'Koneksi ke Firebase gagal. Periksa internet dan coba lagi.',
    'auth/too-many-requests': 'Terlalu banyak percobaan. Coba lagi nanti.',
    'permission-denied': 'Akses ditolak. Periksa status akun, aturan Firestore, atau muat ulang data.',
    'unavailable': 'Firestore tidak dapat dijangkau. Periksa internet dan coba lagi.'
  })[error.code] || error.message || 'Terjadi kesalahan.';
}

const money = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
const clock = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
const calendar = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'UTC' });
export function periodLabel(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? calendar.format(date) : value;
}
export const rupiah = amount => money.format(amount);
export const dateTime = timestamp => timestamp ? `${clock.format(timestamp.toDate())} WIB` : '';

const scripts = new Map();
export function loadScript(url, globalName) {
  if (!scripts.has(url)) {
    scripts.set(url, new Promise((resolve, reject) => {
      const script = node('script');
      script.src = url;
      script.onload = () => globalThis[globalName] ? resolve(globalThis[globalName]) : fail();
      script.onerror = fail;
      function fail() {
        script.remove();
        reject(new Error(`Library ${globalName} tidak bisa dimuat. Periksa koneksi internet.`));
      }
      document.head.append(script);
    }).catch(error => { scripts.delete(url); throw error; }));
  }
  return scripts.get(url);
}