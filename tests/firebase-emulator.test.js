import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = new URL('../js/firebase.js', import.meta.url);
const environment = new URL('./firebase-environment.js', source);
const sdkPrefix = 'https://www.gstatic.com/firebasejs/';
let run = 0;

async function withEmulator({ hostname = '127.0.0.1', failAt }, check) {
  const tag = `?stage2c=${++run}`;
  const app = {}, auth = {}, db = {}, calls = [], cloudImports = [];
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalFetch = globalThis.fetch;
  const outage = Object.assign(new Error('Emulator Firestore tidak dapat dijangkau'), { code: 'unavailable' });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { search: '?emulator=1', hostname } } });
  globalThis.fetch = () => assert.fail('Tes ini tidak boleh membuat request jaringan');
  const spy = (name, result) => (...args) => {
    calls.push([name, ...args]);
    if (name === failAt) throw outage;
    return result;
  };
  const key = Symbol.for('jimpitan.test.firebase-sdk');
  const stub = () => {};
  globalThis[key] = {
    'firebase-app.js': { initializeApp: spy('initializeApp', app) },
    'firebase-auth.js': { getAuth: spy('getAuth', auth), connectAuthEmulator: spy('connectAuthEmulator'),
      onAuthStateChanged: stub, signInWithEmailAndPassword: stub, signOut: stub },
    'firebase-firestore.js': { getFirestore: spy('getFirestore', db), connectFirestoreEmulator: spy('connectFirestoreEmulator'),
      doc: spy('doc', 'profile-ref'), getDocFromServer: async ref => {
        calls.push(['getDocFromServer', ref]);
        throw outage;
      },
      collection: stub, getDocsFromServer: stub, query: stub, where: stub, runTransaction: stub,
      updateDoc: stub, serverTimestamp: stub, onSnapshot: stub, orderBy: stub, startAfter: stub,
      endBefore: stub, limit: stub, limitToLast: stub }
  };
  const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
    if (/firebase-config(?:\.local|\.example)?\.js$/.test(specifier)) {
      cloudImports.push(specifier);
      throw new Error('Konfigurasi produksi tidak boleh dimuat');
    }
    if (specifier === './firebase-environment.js') return nextResolve(environment.href + tag, context);
    if (specifier.startsWith(sdkPrefix)) {
      const file = specifier.split('/').at(-1);
      const bindings = Object.keys(globalThis[key][file]);
      const module = `const sdk = globalThis[Symbol.for(${JSON.stringify(Symbol.keyFor(key))})][${JSON.stringify(file)}];\n` +
        bindings.map(name => `export const ${name} = sdk.${name};`).join('\n');
      const encoded = Buffer.from(`${module}\n// ${tag}`).toString('base64');
      return { url: `data:text/javascript;base64,${encoded}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  } });
  const expected = [
    ['initializeApp', { projectId: 'demo-jimpitan', apiKey: 'demo-jimpitan-key' }],
    ['getAuth', app], ['getFirestore', app], ['connectAuthEmulator', auth, 'http://127.0.0.1:9099'],
    ['connectFirestoreEmulator', db, '127.0.0.1', 8080]
  ];
  try {
    await check({ load: () => import(source.href + tag), calls, expected, db, outage });
    assert.deepEqual(cloudImports, []);
  } finally {
    hooks.deregister();
    delete globalThis[key];
    globalThis.fetch = originalFetch;
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete globalThis.window;
  }
}

test('Firestore tidak tersedia: pembacaan gagal tanpa memuat produksi atau menginisialisasi ulang Firebase', async () => {
  await withEmulator({}, async ({ load, calls, expected, db, outage }) => {
    const firebase = await load();
    await assert.rejects(() => firebase.getUser('uid-demo'), error => error === outage);
    assert.deepEqual(calls, [...expected, ['doc', db, 'users', 'uid-demo'], ['getDocFromServer', 'profile-ref']]);
  });
});

for (const failAt of ['connectAuthEmulator', 'connectFirestoreEmulator']) {
  test(`${failAt} gagal: inisialisasi berhenti tanpa fallback ke produksi`, async () => {
    await withEmulator({ hostname: 'localhost', failAt }, async ({ load, calls, expected, outage }) => {
      await assert.rejects(load, error => error === outage);
      assert.deepEqual(calls, expected.slice(0, expected.findIndex(([name]) => name === failAt) + 1));
    });
  });
}

test('mode emulator pada host non-loopback ditolak sebelum Firebase diinisialisasi', async () => {
  await withEmulator({ hostname: 'example.test' }, async ({ load, calls }) => {
    await assert.rejects(load, /Mode emulator hanya dapat dibuka melalui localhost atau 127\.0\.0\.1/);
    assert.deepEqual(calls, []);
  });
});