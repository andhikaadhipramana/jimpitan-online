import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Timestamp } from 'firebase/firestore';
import { createFixture, validateFixture } from './fixtures.js';
import { adminEmail, host, origin, password, ports, projectId, validateEnvironment } from './settings.js';

const authProject = `/identitytoolkit.googleapis.com/v1/projects/${projectId}`;
const documents = `/v1/projects/${projectId}/databases/(default)/documents`;

async function request(key, path, body) {
  assert(['hub', 'auth', 'firestore'].includes(key) && path.startsWith('/') && !path.startsWith('//'));
  const result = await fetch(origin(key) + path, { redirect: 'error', signal: AbortSignal.timeout(8000),
    method: body ? 'POST' : 'GET', headers: { ...(key === 'hub' ? {} : { Authorization: 'Bearer owner' }),
      ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  assert(result.ok, `Endpoint ${key}${path}: HTTP ${result.status} ${await result.clone().text()}`);
  return result.json();
}

export async function verifyHub(temp, pid) {
  const locator = JSON.parse(await readFile(join(temp, `hub-${projectId}.json`), 'utf8'));
  assert.equal(locator.pid, pid, 'Locator Hub bukan milik proses 11A');
  assert.deepEqual(locator.origins, [origin('hub')], 'Endpoint locator Hub tidak sesuai');
  const root = await request('hub', '/');
  assert.equal(root.pid, pid, 'PID Hub bukan milik launcher');
  assert.deepEqual(root.origins, [origin('hub')], 'Endpoint Hub tidak sesuai');
  const services = await request('hub', '/emulators');
  for (const name of ['hub', 'auth', 'firestore', 'logging']) {
    assert.equal(services[name]?.host, host, `Host ${name} bukan loopback 11A`);
    assert.equal(services[name]?.port, ports[name], `Port ${name} bukan port 11A`);
  }
  assert.deepEqual(Object.keys(services).sort(), ['auth', 'firestore', 'hub', 'logging']);
}

function value(data) {
  if (data === null) return { nullValue: null };
  if (data instanceof Timestamp) return { timestampValue: data.toDate().toISOString() };
  if (typeof data === 'string') return { stringValue: data };
  if (typeof data === 'boolean') return { booleanValue: data };
  if (Number.isSafeInteger(data)) return { integerValue: String(data) };
  return { mapValue: { fields: fields(data) } };
}
const fields = data => Object.fromEntries(Object.entries(data).map(([key, item]) => [key, value(item)]));
const createOnly = (path, data) => ({ update: { name: `projects/${projectId}/databases/(default)/documents/${path}`,
  fields: fields(data) }, currentDocument: { exists: false } });

export async function seed(name, temp, pid) {
  validateEnvironment();
  // Validate before any write and repeat with the actual Auth UIDs.
  validateFixture(name, createFixture(name, 'fixture-admin', 'fixture-recorder'));
  await verifyHub(temp, pid);
  const [{ users }, { collectionIds }] = await Promise.all([
    request('auth', `${authProject}/accounts:batchGet?maxResults=1`),
    request('firestore', `${documents}:listCollectionIds`, { pageSize: 1 })
  ]);
  const nonempty = [users?.length && 'Auth', collectionIds?.length && 'Firestore'].filter(Boolean);
  assert(!nonempty.length, `${nonempty.join(' dan ')} 11A tidak kosong. Tidak ada data yang ditimpa atau dihapus.`);
  const profiles = [];
  for (const [email, nama, role] of [[adminEmail, 'Admin Fixture 11A', 'admin'],
    ['petugas-11a@jimpitan.example.test', 'Petugas Fixture 11A', 'petugas']]) {
    const { localId } = await request('auth', `${authProject}/accounts`, { email, password, displayName: nama });
    assert.match(localId, /^[A-Za-z0-9_-]+$/, 'UID Auth 11A tidak valid');
    profiles.push({ localId, data: { nama, role, aktif: true } });
  }
  const fixture = createFixture(name, profiles[0].localId, profiles[1].localId);
  const manifest = validateFixture(name, fixture);
  const writes = [...profiles.map(({ localId, data }) => createOnly(`users/${localId}`, data)),
    ...fixture.houses.map(data => createOnly(`rumah/${data.kode}`, data)),
    ...fixture.payments.map(({ id, data }) => createOnly(`pembayaran/${id}`, data)),
    ...fixture.logs.map(data => createOnly(`auditPembayaran/${data.aktivitasId}`, data))];
  const { writeResults } = await request('firestore', `${documents}:commit`, { writes });
  assert.equal(writeResults?.length, writes.length, 'Jumlah write result 11A tidak cocok');
  return manifest;
}