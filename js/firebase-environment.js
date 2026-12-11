export const demoConfig = { projectId: 'demo-jimpitan', apiKey: 'demo-jimpitan-key' };
export const useEmulators = new URLSearchParams(window.location.search).get('emulator') === '1';

if (useEmulators && !['localhost', '127.0.0.1'].includes(window.location.hostname)) {
  throw new Error('Mode emulator hanya dapat dibuka melalui localhost atau 127.0.0.1.');
}

async function loadLocalConfig() {
  try { return (await import('./firebase-config.local.js')).firebaseConfig ?? null; }
  catch { return null; }
}

export const firebaseConfig = useEmulators ? demoConfig : await loadLocalConfig();