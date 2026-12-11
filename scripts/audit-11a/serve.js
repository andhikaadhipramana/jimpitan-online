import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { adminEmail, firebaseConfig, host, origin, ports } from './settings.js';

const source = new URL('../../', import.meta.url);
const sdkOrigin = 'https://www.gstatic.com';
const banner = 'ISOLATED TEST — STAGE 3D UJI 11A';
const modules = ['admin', 'app', 'audit', 'audit-data', 'firebase', 'payment', 'period', 'report-data', 'scan', 'seed', 'ui'];
const csp = `default-src 'none'; script-src 'self' ${sdkOrigin}; style-src 'self'; img-src 'self' data:; ` +
  `connect-src ${origin('auth')} ${origin('firestore')}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

function replaceOnce(text, from, to) {
  assert.equal(text.split(from).length, 2, 'Bootstrap/salinan sumber berubah; hentikan build 11A');
  return text.replace(from, to);
}

export async function prepareServer(manifest, isReady) {
  const assets = new Map();
  const sourceText = path => readFile(new URL(path, source), 'utf8');
  let html = await sourceText('index.html');
  html = replaceOnce(html, '<body>', `<body>\n  <aside class="notice unpaid" role="note">` +
    `<strong>${banner}</strong> · ${manifest.fixture} · <a href="/expectations.json">Manifest ekspektasi</a></aside>`);
  assets.set('/', ['text/html', html]);
  assets.set('/index.html', assets.get('/'));
  assets.set('/styles.css', ['text/css', await sourceText('styles.css')]);
  assets.set('/expectations.json', ['application/json', JSON.stringify(manifest, null, 2)]);
  const environmentImport = "import { firebaseConfig, useEmulators } from './firebase-environment.js';";
  const checkOrigin = `if (window.location.origin !== ${JSON.stringify(origin('web'))}) throw new Error('Origin bukan 11A');\n`;
  for (const name of modules) {
    const path = `js/${name}.js`;
    let text = await sourceText(path);
    if (name === 'app' || name === 'firebase') {
      text = replaceOnce(text, environmentImport, checkOrigin + `const firebaseConfig = ${JSON.stringify(firebaseConfig)};` +
        (name === 'app' ? '\nconst useEmulators = true;' : ''));
    }
    if (name === 'firebase') {
      const original = /if \(useEmulators\) \{\r?\n  connectAuthEmulator\(auth, 'http:\/\/127\.0\.0\.1:9099'\);\r?\n  connectFirestoreEmulator\(db, '127\.0\.0\.1', 8080\);\r?\n\}/g;
      const matches = text.match(original);
      assert.equal(matches?.length, 1, 'Koneksi bootstrap sumber berubah; hentikan build 11A');
      text = replaceOnce(text, matches[0], `connectAuthEmulator(auth, '${origin('auth')}');\n` +
        `connectFirestoreEmulator(db, '${host}', ${ports.firestore});`);
      assert(!/firebase-config|firebase-environment|useEmulators|:9099|\b8080\b/.test(text));
    }
    assets.set(`/${path}`, ['text/javascript', text]);
  }
  return createServer((req, res) => {
    const validHost = req.headers.host === `${host}:${ports.web}`;
    const ready = isReady();
    const path = req.url?.split('?')[0];
    const asset = ready && validHost && req.method === 'GET' && assets.get(path);
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.writeHead(asset ? 200 : !validHost ? 421 : !ready ? 503 : 404, { 'Content-Type': `${asset ? asset[0] : 'text/plain'}; charset=utf-8` });
    res.end(asset ? asset[1] : `Bukan aset pengujian 11A. Login pengujian: ${adminEmail}`);
  });
}