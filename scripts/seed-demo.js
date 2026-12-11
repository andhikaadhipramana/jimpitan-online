const projectId = 'demo-jimpitan';
const host = '127.0.0.1';
const auth = `http://${host}:9099`;
const authProject = `${auth}/identitytoolkit.googleapis.com/v1/projects/${projectId}`;
const firestore = `http://${host}:8080/v1/projects/${projectId}/databases/(default)/documents`;
const accounts = [
  ['admin@jimpitan.example.test', 'Admin Demo', 'admin'],
  ['petugas1@jimpitan.example.test', 'Petugas Demo 1', 'petugas'],
  ['petugas2@jimpitan.example.test', 'Petugas Demo 2', 'petugas']
];
const password = 'Jimpitan-Emulator-2B!';
const houses = [
  ['A001', 'Warga Demo 1', 'Blok Demo No. 1', '2026-12-06'],
  ['A002', 'Warga Demo 2', 'Blok Demo No. 2', '2026-12-06'],
  ['A003', 'Warga Demo 3', 'Blok Demo No. 3', '2026-11-22']
];

async function request(url, { body, owner = false } = {}) {
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'http:' || endpoint.hostname !== host || !['4400', '9099', '8080'].includes(endpoint.port)) {
    throw new Error('Endpoint bukan emulator loopback yang diizinkan.');
  }
  const headers = owner ? { Authorization: 'Bearer owner' } : {};
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(endpoint, {
    method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
    redirect: 'error', signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} dari ${endpoint.pathname}.`);
  return response.json();
}

function createOnly(path, data) {
  const fields = Object.fromEntries(Object.entries(data).map(([key, value]) =>
    [key, typeof value === 'boolean' ? { booleanValue: value } : { stringValue: value }]));
  return { update: { name: `projects/${projectId}/databases/(default)/documents/${path}`, fields },
    currentDocument: { exists: false } };
}

async function seed() {
  if (process.argv.length !== 2) throw new Error('Seeder ini tidak menerima argumen proyek atau endpoint.');
  for (const key of ['GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT', 'FIREBASE_PROJECT']) {
    if (process.env[key] && process.env[key] !== projectId) throw new Error(`${key} bukan ${projectId}.`);
  }
  if (process.env.FIREBASE_CONFIG && JSON.parse(process.env.FIREBASE_CONFIG).projectId !== projectId) {
    throw new Error('FIREBASE_CONFIG bukan proyek demo.');
  }
  for (const [key, port] of [['FIREBASE_AUTH_EMULATOR_HOST', 9099], ['FIRESTORE_EMULATOR_HOST', 8080]]) {
    if (process.env[key] && ![`${host}:${port}`, `localhost:${port}`].includes(process.env[key])) {
      throw new Error(`${key} tidak menunjuk ke port emulator loopback yang diizinkan.`);
    }
  }
  const hub = await request(`http://${host}:4400/emulators`);
  if (hub.auth?.host !== host || hub.auth.port !== 9099 || hub.firestore?.host !== host || hub.firestore.port !== 8080) {
    throw new Error('Hub tidak melaporkan Auth dan Firestore pada endpoint loopback yang diwajibkan.');
  }
  const { users } = await request(`${authProject}/accounts:batchGet?maxResults=1`, { owner: true });
  if (users?.length) throw new Error('Auth demo sudah berisi akun. Seeder tidak akan menghapus atau menimpa akun.');
  for (const name of ['users', 'rumah', 'pembayaran', 'auditPembayaran']) {
    const { documents } = await request(`${firestore}/${name}?pageSize=1`, { owner: true });
    if (documents?.length) throw new Error(`Koleksi ${name} sudah berisi data. Seeder tidak akan menimpa data.`);
  }

  const profiles = [];
  for (const [email, nama, role] of accounts) {
    const { localId } = await request(`${authProject}/accounts`, {
      owner: true, body: { email, password, displayName: nama }
    });
    if (!localId) throw new Error('Auth Emulator tidak mengembalikan UID.');
    profiles.push(createOnly(`users/${localId}`, { nama, role, aktif: true }));
  }
  const writes = [...profiles, ...houses.map(([kode, namaKK, alamat, periodeMulai]) =>
    createOnly(`rumah/${kode}`, { kode, namaKK, alamat, periodeMulai, aktif: true }))];
  const { writeResults } = await request(`${firestore}:commit`, { body: { writes }, owner: true });
  if (writeResults?.length !== writes.length) throw new Error('Jumlah hasil commit fixture tidak sesuai.');
  console.log(`${projectId}: 3 akun Auth, 3 profil dan 3 rumah siap. Pembayaran serta audit belum diisi.`);
  for (const [email, nama] of accounts) console.log(`- ${nama}: ${email}`);
}

seed().catch(error => {
  console.error(`Seed demo dihentikan: ${error.message}`);
  console.error('Tidak ada penghapusan otomatis. Jika seed sempat berjalan sebagian, periksa Emulator UI.');
  process.exitCode = 1;
});