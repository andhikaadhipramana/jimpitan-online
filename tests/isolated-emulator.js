export const isolatedProject = 'demo-jimpitan-audit-test';
export const isolatedHost = '127.0.0.1';
export const isolatedFirestorePort = 18080;
export const isolatedAuthPort = 19099;

export function requireIsolatedEmulator(env = process.env, { auth = false } = {}) {
  let configuredProject;
  try { configuredProject = JSON.parse(env.FIREBASE_CONFIG ?? '{}')?.projectId; }
  catch { configuredProject = null; }
  if (env.GCLOUD_PROJECT !== isolatedProject || env.FIRESTORE_EMULATOR_HOST !== `${isolatedHost}:${isolatedFirestorePort}`
    || env.FIREBASE_EMULATOR_HUB !== `${isolatedHost}:14400`
    || (auth ? env.FIREBASE_AUTH_EMULATOR_HOST !== `${isolatedHost}:${isolatedAuthPort}`
      : env.FIREBASE_AUTH_EMULATOR_HOST !== undefined)
    || (env.FIREBASE_CONFIG !== undefined && configuredProject !== isolatedProject)
    || ['GOOGLE_CLOUD_PROJECT', 'FIREBASE_PROJECT'].some(key => env[key] !== undefined && env[key] !== isolatedProject)) {
    throw new Error('Suite ini hanya boleh dijalankan lewat skrip regresi pada emulator demo terisolasi.');
  }
}