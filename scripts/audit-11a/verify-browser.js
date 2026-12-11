import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { adminEmail, origin, password, projectId } from './settings.js';

const [edge, name, output] = process.argv.slice(2);
assert(edge && ['pagination-43', 'cache-107'].includes(name) && output,
  'Argumen: <msedge.exe> <pagination-43|cache-107> <log-json>');
const url = `${origin('web')}/`;
const html = await fetch(url, { redirect: 'error' });
assert.equal(html.status, 200);
const csp = html.headers.get('content-security-policy');
assert.equal(csp.split('; ').find(part => part.startsWith('connect-src ')), `connect-src ${origin('auth')} ${origin('firestore')}`);
assert.match(await html.text(), /ISOLATED TEST — STAGE 3D UJI 11A/);
for (const path of ['js/firebase-config.js', 'js/firebase-environment.js']) {
  assert.equal((await fetch(url + path, { redirect: 'error' })).status, 404);
}
const manifest = await (await fetch(url + 'expectations.json')).json();
assert.equal(manifest.fixture, name);
const userDir = await mkdtemp(join(tmpdir(), 'jimpitan-11a-edge-'));
const browser = spawn(edge, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-component-update', '--no-proxy-server', '--remote-debugging-port=0', `--user-data-dir=${userDir}`, 'about:blank'],
{ windowsHide: true, stdio: 'ignore' });
let socket;
try {
  let devtools;
  for (let i = 0; i < 100; i++) {
    if (browser.exitCode !== null) break;
    try { devtools = (await readFile(join(userDir, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0]; break; }
    catch (error) { if (error.code !== 'ENOENT') throw error; await sleep(150); }
  }
  assert.match(devtools, /^\d+$/, 'CDP Edge tidak siap');
  const tabs = await (await fetch(`http://127.0.0.1:${devtools}/json/list`)).json();
  const tab = tabs.find(item => item.type === 'page');
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let seq = 0, authUnavailable = false;
  const pending = new Map(), sent = new Set(), rejected = new Set();
  const allowed = new Set([origin('web'), origin('auth'), origin('firestore'), 'https://www.gstatic.com']);
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 60000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  socket.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject, timer } = pending.get(msg.id);
      clearTimeout(timer);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    }
    if (msg.method === 'Fetch.requestPaused') {
      const { request, requestId } = msg.params;
      const target = new URL(request.url).origin;
      const pass = allowed.has(target);
      (pass ? sent : rejected).add(target);
      const deliver = pass && !(authUnavailable && target === origin('auth'));
      send(deliver ? 'Fetch.continueRequest' : 'Fetch.failRequest', deliver ? { requestId } :
        { requestId, errorReason: 'BlockedByClient' }).catch(error => console.error(error));
    }
  });
  await send('Fetch.enable', { patterns: [{ urlPattern: 'http*' }] });
  await send('Page.enable');
  await send('Page.navigate', { url });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  for (let i = 0; i < 100; i++) {
    if (await evaluate(`location.href === ${JSON.stringify(url)} && !!document.querySelector('aside')`).catch(() => false)) break;
    await sleep(150);
  }
  const result = await evaluate(`(async () => {
    const check = (ok, message) => { if (!ok) throw new Error(message); };
    const equal = (a, b, message) => check(JSON.stringify(a) === JSON.stringify(b), message);
    const violations = [];
    addEventListener('securitypolicyviolation', e => { if (e.effectiveDirective === 'connect-src') violations.push(e.blockedURI); });
    const probes = ['http://127.0.0.1:9099', 'http://127.0.0.1:8080', 'https://firestore.googleapis.com', 'https://identitytoolkit.googleapis.com'];
    await Promise.all(probes.map(target => fetch(target).then(() => { throw new Error('CSP allow: ' + target); }, () => {})));
    await new Promise(resolve => setTimeout(resolve, 100));
    check(probes.every(target => violations.some(uri => uri.startsWith(target))), 'CSP did not block every probe: ' + violations);
    const db = await import('/js/firebase.js');
    await db.auth.authStateReady();
    for (let i = 0; i < 100 && document.getElementById('login').hidden; i++) await new Promise(resolve => setTimeout(resolve, 50));
    check(!document.getElementById('login').hidden, 'salinan app tidak membuka form login');
    const { user } = await db.signInWithEmailAndPassword(db.auth, ${JSON.stringify(adminEmail)}, ${JSON.stringify(password)});
    check(db.auth.app.options.projectId === ${JSON.stringify(projectId)}, 'wrong project');
    check((await db.getUser(user.uid)).role === 'admin', 'admin profile missing');
    const manifest = ${JSON.stringify(manifest)};
    const cases = [];
    for (const { filter, pages } of manifest.filters) {
      let cursor = null;
      for (let i = 0; i < Math.max(1, pages.length); i++) {
        const page = await db.listAuditPage({ filters: filter, cursor });
        equal(page.items.map(item => item.id), pages[i]?.ids ?? [], 'forward order/filter ' + JSON.stringify(filter) + ' #' + i);
        equal(page.hasNext, i < pages.length - 1, 'hasNext');
        equal(page.hasPrevious, i > 0, 'hasPrevious');
        if (i) {
          const reversed = await db.listAuditPage({ filters: filter, cursor: page.firstCursor, backwards: true });
          equal(reversed.items.map(item => item.id), pages[i - 1].ids, 'reverse order');
        }
        cursor = page.nextCursor;
      }
      cases.push(pages.map(page => page.ids.length));
    }
    let cache = null;
    if (manifest.cache) {
      const { createAuditController } = await import('/js/audit.js');
      const requests = [], states = [], session = { role: 'admin' };
      const controller = createAuditController({ listAuditPage: args => {
        requests.push({ backwards: Boolean(args.backwards), cursor: args.cursor?.id ?? null });
        return db.listAuditPage(args);
      }, getUser: db.getUser, getSession: () => session, isActive: () => true, onActor: () => {},
        onState: state => { if (state.kind === 'page') states.push(state.page.number); } });
      await controller.apply({});
      for (let i = 0; i < 5; i++) await controller.next();
      equal(requests.length, 6, 'forward query count');
      for (let i = 0; i < 4; i++) await controller.previous();
      equal(requests.length, 6, 'LRU cached pages issued reads');
      await controller.previous();
      equal(states, [...manifest.cache.forward, ...manifest.cache.backward], 'cache sequence');
      equal(requests.length, 7, 'evicted page did not requery');
      equal(requests.at(-1), { backwards: true, cursor: manifest.cache.serverRead.endBefore }, 'eviction cursor');
      cache = { states, reads: requests.length, last: requests.at(-1) };
    }
    await db.signOut(db.auth);
    return { fixture: manifest.fixture, cases, cache, violations };
  })()`);
  authUnavailable = true;
  const outage = await evaluate(`(async () => {
    const db = await import('/js/firebase.js');
    try { await db.signInWithEmailAndPassword(db.auth, ${JSON.stringify(adminEmail)}, ${JSON.stringify(password)}); }
    catch (error) { return error.code; }
    return 'unexpected-success';
  })()`);
  assert.equal(outage, 'auth/network-request-failed');
  assert.equal(rejected.size, 0, `Permintaan di luar daftar lolos CSP: ${[...rejected]}`);
  for (const target of allowed) assert(sent.has(target), `Tidak ada trafik ke ${target}`);
  const evidence = { ...result, outage, csp, networkOrigins: [...sent].sort(), unexpectedNetworkOrigins: [...rejected] };
  await writeFile(output, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence));
} finally {
  socket?.close();
  if (browser.exitCode === null) browser.kill();
}