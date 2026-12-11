import assert from 'node:assert/strict';

export const host = '127.0.0.1';
export const projectId = 'demo-jimpitan-audit-11a';
export const ports = Object.freeze({ auth: 19100, firestore: 18081, websocket: 19151, hub: 14411, logging: 14511, web: 15111 });
export const origin = key => `http://${host}:${ports[key]}`;
export const adminEmail = 'admin-11a@jimpitan.example.test';
export const password = 'Local-11A-Only!107';
export const firebaseConfig = Object.freeze({ projectId, apiKey: `${projectId}-key` });

export function validateEnvironment() {
  for (const name of ['GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT', 'FIREBASE_PROJECT']) {
    if (process.env[name] !== undefined) assert.equal(process.env[name], projectId, `${name} bukan proyek 11A`);
  }
  if (process.env.FIREBASE_CONFIG !== undefined) {
    assert.equal(JSON.parse(process.env.FIREBASE_CONFIG).projectId, projectId, 'FIREBASE_CONFIG bukan proyek 11A');
  }
  for (const [name, key] of [['FIRESTORE_EMULATOR_HOST', 'firestore'], ['FIREBASE_AUTH_EMULATOR_HOST', 'auth'], ['FIREBASE_EMULATOR_HUB', 'hub']]) {
    if (process.env[name] !== undefined) assert.equal(process.env[name], `${host}:${ports[key]}`, `${name} bukan endpoint 11A`);
  }
}