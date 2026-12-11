# Arsitektur Jimpitan Online

[Kembali ke README](../README.md) · [Panduan pengujian lokal](testing.md)

## Frontend dan autentikasi

Browser memuat `index.html`, `styles.css`, dan modul Vanilla JavaScript di `js/`. Tidak ada framework frontend atau backend server aplikasi khusus. `app.js` mengelola sesi, navigasi, dan Riwayat; `scan.js` menangani pemilihan rumah dan formulir pembayaran; `admin.js` menangani administrasi, rekap, dan ekspor. `audit.js` dan `audit-data.js` menangani tampilan serta kueri Audit Log. `firebase.js` menghubungkan klien ke Firebase, `firebase-environment.js` memilih lingkungan, dan `payment.js` menangani transaksi.

Login email/password memakai Firebase Authentication. Setelah login, browser menggunakan UID dari sesi untuk membaca profil `users/<uid>` di Firestore. UID adalah identitas unik; profil berisi nama, role `admin` atau `petugas`, dan status `aktif`. Pengguna harus memiliki profil aktif untuk memakai aplikasi. Nama yang tampil mengikuti profil saat ini, bukan nama pada saat transaksi.

```mermaid
flowchart LR
    A[Admin] --> B[Browser Jimpitan Online]
    P[Petugas] --> B
    B -->|Login email dan password| AUTH[Firebase Authentication]
    AUTH -->|Sesi dengan UID| B
    subgraph DB[Cloud Firestore]
        R[Firestore Security Rules]
        U["users: profil dengan ID UID"]
        H[rumah]
        Y[pembayaran]
        L[auditPembayaran]
        R -->|Periksa profil pemohon| U
        R --> H
        R --> Y
        R --> L
        Y ---|Satu transaksi atomik| L
    end
    B -->|Baca profil dengan UID dan ajukan operasi data| R
```

Rules merupakan bagian dari Firestore, bukan server terpisah. Di lingkungan lokal, Firebase Emulator Suite menggantikan layanan Auth dan Firestore pada diagram.

## Koleksi Firestore

| Koleksi | ID dokumen | Field |
| --- | --- | --- |
| `users` | UID dari Auth | `nama`, `role`, `aktif` |
| `rumah` | Kode rumah | `kode`, `namaKK`, `alamat`, `aktif`, `periodeMulai` |
| `pembayaran` | `<kodeRumah>_<periode>` | `rumahId`, `periode`, `nominal`, `petugasId`, `status`, `dibatalkanOleh`, `dibatalkanPada`, `catatan`, `dibuatPada`, `auditTerakhirId` |
| `auditPembayaran` | ID aktivitas | `aktivitasId`, `pembayaranId`, `rumahId`, `periode`, `jenis`, `aktorUid`, `waktu`, `sebelum`, `sesudah` |

## Keamanan dan izin akses

Antarmuka menyembunyikan menu khusus Admin, tetapi Firestore Security Rules yang memeriksa izin dan memvalidasi data. Rules hanya mengizinkan Admin aktif menambah atau mengubah rumah dan profil Petugas. Admin aktif dapat membaca semua Riwayat dan Audit Log. Kueri Riwayat Petugas harus dibatasi ke `petugasId` miliknya.

Pembatasan kueri tersebut tidak berlaku untuk `get` satu dokumen pembayaran berdasarkan ID: akun aktif boleh membacanya untuk memeriksa status. Seluruh isi dokumen ikut terbaca, termasuk nominal, UID, dan `catatan` pembayaran yang dibuat petugas lain. Jangan menyimpan informasi pribadi atau sensitif dalam catatan. Akses baca ini tidak memberikan hak untuk membatalkan pembayaran petugas lain.

## Alur dan integritas pembayaran

```mermaid
flowchart TD
    A[Petugas login] --> B[Scan QR atau cari rumah]
    B --> C[Periksa rumah aktif dan periode Minggu WIB]
    C --> D{Status bisa diperiksa?}
    D -->|Tidak| E[Perbaiki pilihan atau periksa ulang]
    E --> B
    D -->|Ya| F{Pembayaran valid sudah ada?}
    F -->|Ya| G[Tampilkan sudah bayar dan tolak pencatatan ganda]
    F -->|Tidak| H[Petugas menerima uang tunai]
    H --> I[Petugas mengirim formulir pembayaran]
    I --> J[Baca ulang dokumen dalam transaksi]
    J --> K{Pembayaran valid sudah ada?}
    K -->|Ya| G
    K -->|Tidak| L[Simpan pembayaran dan Audit Log secara atomik jika Rules mengizinkan]
    L --> M[Tampilkan hasil pencatatan]
```

Aplikasi memeriksa status saat rumah atau periode dipilih dan menonaktifkan penyimpanan jika pembayaran sudah `valid` atau status belum dapat dipastikan. Bila formulir dikirim, transaksi membaca lagi ID `<kodeRumah>_<periode>` agar pembayaran yang baru saja dicatat oleh sesi lain tidak tertimpa. Jika hasil commit belum dapat dipastikan, aplikasi meminta pengguna memeriksa ulang status dan Riwayat sebelum mencoba lagi.

Setiap pembuatan, pembatalan, dan pencatatan ulang memperbarui dokumen `pembayaran` dan menambahkan satu dokumen `auditPembayaran` dalam transaksi yang sama. `auditTerakhirId` menunjuk log terbaru, dan `pembayaranId` pada log menunjuk dokumen pembayaran. Rules memeriksa pasangan penulisan dan kecocokan snapshot: **Sebelum** (`sebelum`) bernilai `null` untuk pembuatan pertama; **Sesudah** (`sesudah`) berisi keadaan setelah perubahan. Audit Log bersifat append-only dari sisi klien: tidak dapat diedit atau dihapus.

Admin aktif dapat membatalkan seluruh pembayaran `valid`; Petugas aktif hanya dapat membatalkan catatan dengan `petugasId` miliknya. Pembatalan mengubah status menjadi `batal`, bukan menghapus dokumen. Pencatatan ulang yang sah memakai ID pembayaran yang sama dengan UID pencatat terbaru, sehingga hak pembatalan Petugas mengikuti UID tersebut. Aktivitas sebelumnya tetap dapat dilihat Admin di Audit Log.

## Lingkungan lokal

- **Emulator demo:** `demo-jimpitan` digunakan untuk mencoba alur aplikasi di browser dengan data sintetis dari seeder. Buka aplikasi lewat loopback dengan `?emulator=1`; mode ini tidak memuat konfigurasi lokal dan tidak beralih ke Firebase Cloud bila emulator gagal.
- **Emulator pengujian terisolasi:** regresi dan fixture browser terisolasi memakai proyek demo, port, dan data uji terpisah dari emulator demo manual. Lihat [panduan pengujian lokal](testing.md) untuk perintah regresi dan batas isolasi.
- **Firebase mandiri:** di luar mode emulator, aplikasi membaca `js/firebase-config.local.js` jika tersedia. Salin [template konfigurasi](../js/firebase-config.example.js) hanya untuk proyek milik sendiri dan jangan publikasikan hasilnya. Uji lokal bukan bukti kesiapan production.