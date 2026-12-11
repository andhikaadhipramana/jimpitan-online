# Jimpitan Online

<img src="assets/jimpitan.svg" alt="Logo Jimpitan Online" width="64" height="64">

Aplikasi web untuk membantu pencatatan dan pengelolaan iuran warga menggunakan QR Code. Petugas menerima **uang tunai**; aplikasi hanya mencatat pembayaran, bukan memproses transaksi digital. QR berisi kode rumah, bukan bukti bayar.

**Status:** proyek portofolio dengan data sintetis. Source code telah dipublikasikan di GitHub, telah divalidasi menggunakan Firebase Emulator Suite, dan belum dinyatakan siap production. Aplikasi belum di-deploy secara online.

## Latar belakang dan solusi

Pencatatan manual menyulitkan pengecekan status iuran, rawan pencatatan ganda, dan membuat rekap serta penelusuran perubahan memakan waktu. Jimpitan Online menghubungkan QR dengan data rumah, memeriksa status tiap minggu, menolak catatan ganda, serta menyediakan rekap dan jejak perubahan pembayaran untuk Admin.

## Fitur utama

- Login email/password dengan hak akses berbasis peran (Admin dan Petugas).
- Kelola data rumah dan profil petugas; buat, unduh, dan cetak QR rumah.
- Scan QR lewat kamera atau cari rumah aktif berdasarkan kode atau nama kepala keluarga.
- Periksa status, catat pembayaran mingguan dan tunggakan, serta cegah pencatatan ganda.
- Lihat Riwayat, batalkan pembayaran sesuai hak akses, dan catat ulang pembayaran yang batal.
- Rekap mingguan dan ekspor Excel (`.xlsx`).
- Audit Log dengan snapshot **Sebelum** dan **Sesudah**, filter jenis aktivitas, kode rumah, dan periode, serta pagination (20 aktivitas per halaman).
- Tampilan responsif untuk desktop dan mobile.

## Screenshot aplikasi

Semua tangkapan layar menggunakan data sintetis di emulator lokal. Klik gambar untuk membuka file berukuran asli.

**Rekap desktop — ringkasan iuran mingguan dan total per petugas.**

<a href="docs/screenshots/rekap-desktop.png"><img src="docs/screenshots/rekap-desktop.png" alt="Rekap iuran desktop dengan ringkasan status rumah dan total per petugas" width="880"></a>

<details>
<summary>Lihat tampilan desktop lainnya</summary>

| Login | Riwayat |
| --- | --- |
| <a href="docs/screenshots/login.png"><img src="docs/screenshots/login.png" alt="Formulir login dengan kolom email dan kata sandi yang kosong" width="400"></a> | <a href="docs/screenshots/riwayat.png"><img src="docs/screenshots/riwayat.png" alt="Daftar riwayat pembayaran dan aksi pembatalan Admin" width="400"></a> |
| Formulir masuk | Daftar pembayaran |

| Data rumah | Data petugas |
| --- | --- |
| <a href="docs/screenshots/data-rumah.png"><img src="docs/screenshots/data-rumah.png" alt="Formulir rumah, daftar rumah sintetis, dan aksi QR" width="400"></a> | <a href="docs/screenshots/data-petugas.png"><img src="docs/screenshots/data-petugas.png" alt="Daftar profil Petugas 1 dan Petugas 2 dengan status aktif" width="400"></a> |
| Kelola rumah dan QR | Kelola profil petugas |

**Audit Log desktop — filter aktivitas dan perbandingan snapshot.**

<a href="docs/screenshots/audit-log.png"><img src="docs/screenshots/audit-log.png" alt="Audit Log desktop dengan filter dan snapshot Sebelum serta Sesudah berdampingan" width="640"></a>

</details>

<details>
<summary>Lihat tampilan mobile</summary>

| Rekap mobile | Scan mobile | Audit Log mobile |
| --- | --- | --- |
| <a href="docs/screenshots/rekap-mobile.png"><img src="docs/screenshots/rekap-mobile.png" alt="Ringkasan dan tabel rekap iuran dalam tata letak mobile" width="195"></a> | <a href="docs/screenshots/scan-mobile.png"><img src="docs/screenshots/scan-mobile.png" alt="Halaman Scan mobile dengan pencarian rumah, status periode, dan formulir pembayaran" width="195"></a> | <a href="docs/screenshots/audit-log-mobile.png"><img src="docs/screenshots/audit-log-mobile.png" alt="Audit Log mobile dengan filter dan snapshot pembatalan tersusun vertikal" width="195"></a> |
| Ringkasan mingguan | Cek status dan catat iuran | Detail pembatalan |

</details>

## Teknologi

| Bagian | Teknologi |
| --- | --- |
| Antarmuka | HTML5, CSS3, Vanilla JavaScript (ES modules; tanpa build system) |
| Autentikasi dan data | Firebase Authentication, Cloud Firestore, Firestore Security Rules (`rules_version = '2'`), Firebase JS SDK `13.4.0` |
| Emulator lokal | Firebase Emulator Suite melalui `firebase-tools` `15.38.1` |
| QR dan Excel | `html5-qrcode` `2.3.8` (scan), `qrcode` `1.5.4` (generator), SheetJS `0.20.3` (Excel) |
| Pengujian | `node:test`, `node:assert/strict`, `@firebase/rules-unit-testing` `6.0.0`, dan runner Windows PowerShell |

SDK dan library frontend dimuat dari CDN.

## Hak akses

| Aksi | Admin aktif | Petugas aktif |
| --- | --- | --- |
| Tambah dan kelola rumah | Ya | Tidak |
| Daftarkan dan kelola profil petugas | Ya | Tidak |
| Buat, unduh, dan cetak QR dari menu Rumah | Ya | Tidak ada menu |
| Scan, cari rumah, dan periksa status | Ya | Ya |
| Catat pembayaran baru atau catat ulang setelah batal | Ya | Ya |
| Lihat daftar Riwayat | Semua catatan | Hanya catatan dengan `petugasId` miliknya saat ini |
| Batalkan pembayaran `valid` | Semua catatan | Hanya miliknya; pembayaran petugas lain tidak dapat dibatalkan |
| Rekap dan ekspor Excel | Ya | Tidak |
| Baca Audit Log | Ya | Tidak |

Antarmuka menyembunyikan menu khusus Admin. Firestore Rules tetap memeriksa izin baca/tulis secara terpisah: akun aktif dapat membaca data rumah, tetapi hanya Admin dapat menambah atau mengubahnya dan mengelola profil Petugas. Rekap dan Excel adalah fitur antarmuka; kueri pembayaran per periode tanpa filter UID tidak diizinkan untuk Petugas.

**Batas privasi (Stage 4):** kueri `list` pembayaran untuk Petugas dibatasi oleh `petugasId`, tetapi `get` satu dokumen berdasarkan ID diizinkan untuk setiap akun aktif guna memeriksa status. Pembacaan itu mengembalikan seluruh dokumen, termasuk nominal, UID, dan `catatan`, meski pembayaran dicatat oleh petugas lain. Jangan masukkan informasi pribadi atau sensitif ke kolom catatan.

## Aturan bisnis

- Iuran standar Rp500 per hari atau Rp3.500 per minggu. Nominal per pembayaran dapat disesuaikan: bilangan bulat dari Rp1 sampai Rp1.000.000.000.
- Periode adalah tanggal hari Minggu (`YYYY-MM-DD`) dalam WIB (`Asia/Jakarta`). Aplikasi memilih Minggu terakhir, termasuk hari ini bila hari Minggu. Pembayaran hanya untuk rumah aktif, sejak `periodeMulai`, dan tidak untuk periode mendatang.
- Tunggakan adalah minggu lampau sejak `periodeMulai` yang belum punya pembayaran `valid`. Aplikasi memeriksanya hingga 12 minggu per pemuatan; pengguna juga dapat memilih periode secara langsung. Pembayaran dicatat per minggu, bukan sekaligus untuk beberapa minggu.
- ID `<kodeRumah>_<periode>` mewakili satu rumah dan satu periode. Transaksi dan Rules mencegah catatan `valid` ditimpa. Pembatalan mengubah status ke `batal` tanpa menghapus dokumen. Pencatatan ulang yang sah memakai ID yang sama dan mengganti `petugasId` dengan UID pencatat baru; hak pembatalan Petugas mengikuti UID baru, sementara Admin tetap dapat membatalkan.
- Pembuatan, pembatalan, dan pencatatan ulang menghasilkan Audit Log. Riwayat menampilkan kondisi terakhir dokumen pembayaran; log menyimpan perubahan dari waktu ke waktu.

## Arsitektur dan keamanan

**Browser → Firebase Authentication → profil dan role (`users/<uid>`) → Cloud Firestore.** Authentication mengidentifikasi pengguna; profil menentukan peran dan status aktif. Firestore Security Rules memeriksa hak akses dan validasi data, termasuk otorisasi pembatalan berdasarkan UID.

| Koleksi | ID dan field |
| --- | --- |
| `users` | UID Auth; `nama`, `role`, `aktif` |
| `rumah` | Kode rumah; `kode`, `namaKK`, `alamat`, `aktif`, `periodeMulai` |
| `pembayaran` | `<kodeRumah>_<periode>`; `rumahId`, `periode`, `nominal`, `petugasId`, `status`, `dibatalkanOleh`, `dibatalkanPada`, `catatan`, `dibuatPada`, `auditTerakhirId` |
| `auditPembayaran` | ID aktivitas; `aktivitasId`, `pembayaranId`, `rumahId`, `periode`, `jenis`, `aktorUid`, `waktu`, `sebelum`, `sesudah` |

Dokumen pembayaran dan log pasangannya disimpan secara **atomik** dalam satu transaksi. Rules memastikan keduanya cocok. Audit Log bersifat append-only dari sisi klien: perubahan pembayaran menambahkan log, klien tidak dapat mengubah atau menghapusnya, dan hanya Admin aktif dapat membacanya. Nama yang tampil mengikuti profil saat ini, bukan snapshot nama; UID tetap menjadi identitas unik.

Demo hanya memakai data sintetis. Konfigurasi Firebase lokal diabaikan Git; jangan simpan kredensial, private key, atau data nyata di repositori. Lihat [dokumentasi arsitektur dan alur pembayaran](docs/architecture.md) serta [panduan pengujian lokal](docs/testing.md).

## Quick Start — Emulator First

**Prasyarat:** Node.js **24 LTS mulai 24.15.0** pada seri 24, npm, Java **21** atau versi yang kompatibel dengan emulator, browser modern, dan koneksi internet untuk instalasi dependensi serta unduhan emulator dan SDK/library dari CDN. Runner regresi yang tersedia menggunakan Windows PowerShell. Perintah di bawah menggunakan `npm.cmd` dan `npx.cmd` pada Windows.

1. Clone repository dan masuk ke folder proyek:

   ```powershell
   git clone https://github.com/andhikaadhipramana/jimpitan-online.git
   cd jimpitan-online
   ```
2. Dari folder proyek, instal dependensi terkunci:

   ```powershell
   npm.cmd ci
   ```

3. **Terminal 1:** mulai emulator demo dan biarkan terminal tetap berjalan. Tunggu Auth (`127.0.0.1:9099`) dan Firestore (`127.0.0.1:8080`) siap. Emulator UI ada di `http://127.0.0.1:4000/`.

   ```powershell
   npm.cmd run emulators
   ```

4. **Terminal 2:** dari folder proyek, jalankan seeder pada sesi demo kosong. Seeder memeriksa proyek `demo-jimpitan` dan endpoint loopback, menolak sesi yang sudah berisi data, dan tidak menghapus data. Hasilnya tiga akun, tiga profil, dan tiga rumah sintetis; pembayaran dan Audit Log masih kosong.

   ```powershell
   npm.cmd run seed:demo
   ```

5. Setelah seeder selesai, gunakan **Terminal 2** untuk menjalankan server statis di loopback dan biarkan tetap berjalan. Ini menggunakan `serve` lewat `npx`, bukan skrip npm proyek.

   ```powershell
   npx.cmd --yes serve@14.2.6 -l tcp://127.0.0.1:3000
   ```

6. Buka [aplikasi demo lokal](http://127.0.0.1:3000/?emulator=1). Pertahankan `?emulator=1`: mode ini tidak memuat konfigurasi Cloud dan tidak beralih ke Cloud jika emulator gagal. Jangan buka lewat `file://`. Izinkan kamera bila ingin mencoba scan; gunakan pencarian manual bila kamera tidak tersedia.
7. Login dengan `admin@jimpitan.example.test`, `petugas1@jimpitan.example.test`, atau `petugas2@jimpitan.example.test`. Kata sandi bersama dari seeder: `Jimpitan-Emulator-2B!`. Akun dan kata sandi ini **khusus emulator lokal**, bukan untuk Firebase Cloud.

Hentikan kedua terminal dengan `Ctrl+C` jika selesai. Emulator demo digunakan untuk mencoba aplikasi di browser; regresi memakai proyek, port, dan fixture sendiri tanpa seeder demo. Lihat [panduan pengujian lokal](docs/testing.md) untuk alur uji dan port isolasi.

## Konfigurasi Firebase mandiri (opsional)

Untuk memakai proyek Firebase Cloud milik Anda sendiri, salin [`js/firebase-config.example.js`](js/firebase-config.example.js) menjadi `js/firebase-config.local.js`, lalu isi `firebaseConfig` dengan konfigurasi web proyek Anda. Jangan publikasikan salinan lokal tersebut. Tanpa `?emulator=1`, aplikasi mencoba memuat konfigurasi lokal.

Akun email/password di Firebase Authentication dan dokumen profil `users/<uid>` adalah **dua hal berbeda**. Profil memakai UID akun Auth sebagai ID dokumen, field `nama` berupa string, `role` bernilai `admin` atau `petugas`, serta `aktif` berupa boolean (`true` untuk akses aplikasi). Admin pertama disiapkan melalui Console oleh pemilik proyek. Menu Petugas mendaftarkan profil berdasarkan UID akun yang sudah ada, bukan membuat akun Auth. Menonaktifkan profil tidak menghapus akun Auth.

Validasi di emulator tidak membuktikan kesiapan production. Penggunaan Cloud bukan bagian dari Quick Start.

## Pengujian otomatis

`npm test` menjalankan unit test tanpa emulator. `npm run test:regression` menjalankan seluruh suite secara berurutan dengan runner Windows PowerShell; gunakan `npm.cmd` bila diperlukan di PowerShell.

| Suite | Lulus |
| --- | ---: |
| Unit | 25 |
| Firestore Rules | 27 |
| Pembayaran | 12 |
| Integrasi Audit Log | 7 |
| **Total** | **71** |

Hasil pengujian terakhir pada **Stage 6D.1 — Clean Repository Validation** menunjukkan 71/71 pengujian lulus, 0 gagal, dan 0 dilewati. Pengujian dilakukan dari salinan repository bersih menggunakan emulator terisolasi, bukan melalui CI/CD. Quick Start serta login Admin dan Petugas juga berhasil diverifikasi. Suite destruktif memakai proyek demo, port loopback terpisah, dan guard isolasi. Jangan arahkan suite ke emulator demo manual atau ke Cloud. Runner regresi telah diverifikasi pada Windows PowerShell, bukan lintas platform. Perintah per suite tersedia di [panduan pengujian lokal](docs/testing.md).

## Struktur repository

Berikut struktur repository publik Jimpitan Online.

```text
.
├── assets/                    # Logo SVG
├── docs/
│   ├── architecture.md        # Arsitektur dan alur pembayaran
│   ├── screenshots/          # Tangkapan layar portofolio
│   └── testing.md              # Panduan pengujian lokal
├── js/                        # Modul aplikasi dan template Firebase
├── scripts/                   # Seeder demo dan alat pengujian lokal
│   └── audit-11a/             # Runner regresi dan fixture Audit Log
├── tests/                     # Unit test, Rules, dan integrasi
├── .gitignore
├── firebase.json              # Emulator demo
├── firebase.audit-test.json   # Konfigurasi dasar regresi
├── firebase.audit-11a.json    # Konfigurasi fixture browser terisolasi
├── firestore.rules
├── firestore.indexes.json
├── index.html
├── styles.css
├── package.json
├── package-lock.json
└── README.md
```

## Keterbatasan dan future improvements

- **Historical Rekap belum diimplementasikan.** Rekap minggu lampau memakai data rumah saat ini: rumah aktif yang sudah mulai ditagih dan rumah yang punya pembayaran valid untuk periode itu. Perubahan nama, alamat, atau status rumah dapat mengubah tampilan rekap lampau. Nama petugas juga mengikuti profil saat ini.
- Privasi pembacaan dokumen pembayaran masih terbatas seperti dijelaskan di bagian [Hak akses](#hak-akses). Pembacaan daftar rumah, Riwayat, dan pemeriksaan tunggakan belum dioptimalkan untuk skala besar.
- Indeks belum divalidasi di Firebase Cloud. Uji kueri di emulator tidak membuktikan kesiapan indeks di Cloud.
- Kamera fisik dan pembaca layar belum diuji langsung pada tahap UI/UX terakhir. Ekspor Excel aktual telah diperiksa pada tahap sebelumnya, tetapi tidak diulang setelah revisi Stage 5C.
- Proyek belum dinyatakan siap production.