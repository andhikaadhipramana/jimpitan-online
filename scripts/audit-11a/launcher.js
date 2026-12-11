import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { access, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createFixture, validateFixture } from './fixtures.js';
import { seed, verifyHub } from './seed.js';
import { prepareServer } from './serve.js';
import { adminEmail, host, origin, password, ports, projectId, validateEnvironment } from './settings.js';

const source = fileURLToPath(new URL('../../', import.meta.url));
const cli = join(source, 'node_modules/firebase-tools/lib/bin/firebase.js');
const files = ['firestore.rules', 'firestore.indexes.json', 'firebase.audit-11a.json'];
const fixture = process.argv[2];
let child, server, stopRequested = false;
process.on('SIGINT', () => { stopRequested = true; });
process.on('SIGTERM', () => { stopRequested = true; });

const listening = (socket, port) => new Promise((resolve, reject) => {
  socket.once('error', reject).listen({ port, host, exclusive: true }, () => {
    socket.removeListener('error', reject);
    resolve();
  });
});
const close = socket => new Promise(resolve => socket.close(resolve));

async function checkPorts() {
  // On Windows, a bind attempt alone may not detect a listener using address reuse.
  const active = spawnSync('netstat.exe', ['-ano', '-p', 'tcp'], { windowsHide: true, encoding: 'utf8' });
  assert.equal(active.status, 0, 'Tidak dapat memeriksa port 11A dengan netstat');
  for (const line of active.stdout.split(/\r?\n/)) {
    const [, protocol, local, remote] = line.match(/^\s*(TCP)\s+(\S+)\s+(\S+)/i) ?? [];
    if (!protocol || !remote.endsWith(':0')) continue;
    const port = Number(local.split(':').at(-1));
    assert(!Object.values(ports).includes(port), `Port 11A ${port} sudah dipakai. Tidak menghentikan proses lain.`);
  }
  const sockets = [];
  try {
    for (const port of Object.values(ports)) {
      const socket = createServer();
      try { await listening(socket, port); }
      catch (error) { throw new Error(`Port 11A ${port} tidak dapat dipakai: ${error.code}. Tidak menghentikan proses lain.`); }
      sockets.push(socket);
    }
  } finally { await Promise.all(sockets.map(close)); }
}

async function checkConfig(temp) {
  const data = JSON.parse(await readFile(join(temp, files[2]), 'utf8'));
  assert.deepEqual(data, {
    firestore: { rules: files[0], indexes: files[1] },
    emulators: { auth: { host, port: ports.auth }, firestore: { host, port: ports.firestore, websocketPort: ports.websocket },
      hub: { host, port: ports.hub }, logging: { host, port: ports.logging }, ui: { enabled: false }, singleProjectMode: true }
  }, 'Konfigurasi emulator tidak sama dengan endpoint 11A yang diizinkan');
}

async function run() {
  assert.equal(process.platform, 'win32', 'Launcher 11A ini untuk PowerShell Windows');
  assert.equal(process.argv.length, 3, 'Gunakan run.ps1 -Fixture pagination-43 atau cache-107');
  validateEnvironment();
  const expected = validateFixture(fixture, createFixture(fixture, 'fixture-admin', 'fixture-recorder'));
  await access(cli);
  await checkPorts();
  const temp = join(tmpdir(), `jimpitan-audit-11a-${randomUUID()}`);
  await mkdir(temp);
  console.log(`Sesi: ${temp}`);
  for (const file of files) await copyFile(join(source, file), join(temp, file));
  await checkConfig(temp);
  let ready = false;
  server = await prepareServer(expected, () => ready);
  await listening(server, ports.web);
  const logPath = join(temp, 'emulator.log');
  await writeFile(logPath, '', { flag: 'wx' });
  const cliLog = createWriteStream(logPath, { flags: 'a' });
  const env = { ...process.env, TEMP: temp, TMP: temp, CI: 'true', FIREBASE_CLI_DISABLE_USAGE_REPORTING: 'true',
    FIREBASE_TOKEN: '', GCLOUD_PROJECT: projectId };
  child = spawn(process.execPath, [cli, 'emulators:start', '--non-interactive', '--config', files[2], '--project', projectId,
    '--only', 'auth,firestore'], { cwd: temp, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let startupError;
  child.on('error', error => { startupError = error; });
  child.stdout.pipe(cliLog, { end: false });
  child.stderr.pipe(cliLog, { end: false });
  child.on('close', () => cliLog.end());
  const deadline = Date.now() + 60000;
  for (;;) {
    if (stopRequested) return;
    if (startupError || child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Emulator 11A gagal start. Lihat ${join(temp, 'emulator.log')}`, { cause: startupError });
    }
    const log = await readFile(join(temp, 'emulator.log'), 'utf8');
    if (log.includes('All emulators ready!')) break;
    if (Date.now() >= deadline) throw new Error(`Emulator 11A belum siap setelah 60 detik. Lihat ${join(temp, 'emulator.log')}`);
    await sleep(300);
  }
  await verifyHub(temp, child.pid);
  const manifest = await seed(fixture, temp, child.pid);
  assert.deepEqual(manifest, expected, 'Manifest berubah saat seed');
  await writeFile(join(temp, 'expectations.json'), JSON.stringify(manifest, null, 2), { flag: 'wx' });
  await writeFile(join(temp, 'ready.json'), JSON.stringify({ fixture, projectId, url: origin('web'), launcherPid: process.pid,
    emulatorPid: child.pid }), { flag: 'wx' });
  ready = true;
  console.log(`READY ${fixture} (${manifest.count}) — ${origin('web')}/\nAdmin: ${adminEmail}\nSandi lokal: ${password}`);
  for (;;) {
    if (stopRequested || await access(join(temp, 'stop.request')).then(() => true, error => {
      if (error.code !== 'ENOENT') throw error;
      return false;
    })) break;
    if (child.exitCode !== null || child.signalCode !== null) throw new Error('Proses emulator 11A keluar tiba-tiba');
    await sleep(400);
  }
}

try { await run(); }
catch (error) { console.error(`11A dihentikan: ${error.message}`); process.exitCode = 1; }
finally {
  if (server?.listening) { server.closeAllConnections(); await close(server); }
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    // Never use a port's PID, image name, or a PID read from disk to terminate processes.
    const result = spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, encoding: 'utf8' });
    if (result.status !== 0) {
      console.error(`Gagal menghentikan proses anak 11A ${child.pid}: ${result.stderr || result.error || result.status}`);
      process.exitCode = 1;
    }
  }
  if (child && !process.exitCode) console.log('STOPPED — hanya proses 11A yang dihentikan.');
}