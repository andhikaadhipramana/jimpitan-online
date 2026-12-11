# Panduan pengujian lokal

Ikuti [Quick Start](../README.md#quick-start--emulator-first) untuk prasyarat dan instalasi. Jalankan perintah berikut dari folder proyek di Windows PowerShell.

| Perintah | Cakupan |
| --- | --- |
| `npm.cmd test` | Unit test, tanpa emulator atau jaringan |
| `npm.cmd run test:regression` | Unit, Firestore Rules, pembayaran, dan integrasi Audit Log |
| `npm.cmd run test:rules` | Firestore Rules |
| `npm.cmd run test:payments` | Integrasi pembayaran dan retry |
| `npm.cmd run test:audit` | Integrasi Audit Log |

## Isolasi regresi

- Pakai terminal baru tanpa variabel proyek atau endpoint Firebase yang diwariskan. Pastikan port loopback `18080` (Firestore), `19099` (Auth), `14400` (Hub), `14500` (logging), dan `19150` (WebSocket) bebas.
- Runner memakai proyek `demo-jimpitan-audit-test`, direktori sementara, dan `emulators:exec` untuk memulai emulator sesuai suite serta menghentikannya setelah selesai. Suite menyiapkan fixture sendiri; jangan jalankan `seed:demo` untuk regresi.
- Sebagian tes membersihkan data Firestore. Guard memeriksa proyek dan endpoint isolasi (termasuk Auth bila diperlukan). Jalankan tes lewat runner, bukan langsung terhadap emulator manual atau Cloud. Log tersimpan di lokasi yang dicetak sebagai `Log regresi`; jangan publikasikan log mentah.

## Pemeriksaan manual singkat

Gunakan sesi demo sintetis dari README, terpisah dari regresi. Checklist ini merupakan langkah yang dapat dicoba, bukan laporan hasil uji.

1. Masuk sebagai Petugas pertama, cari rumah aktif, pilih satu minggu, dan catat pembayaran. Pilih rumah dan periode yang sama lagi; aplikasi seharusnya menunjukkan bahwa periode sudah dibayar dan menolak penyimpanan ulang.
2. Sebagai Petugas kedua, periksa status rumah yang sama. Status sudah bayar dapat terlihat, tetapi catatan tersebut tidak muncul dalam daftar Riwayat Petugas kedua.
3. Sebagai Admin, batalkan pembayaran dari Riwayat. Sebagai Petugas kedua, catat ulang pembayaran. Pastikan catatan muncul di Riwayat Petugas kedua dengan aksi pembatalan dan tidak lagi muncul di Riwayat Petugas pertama.
4. Sebagai Admin, periksa total Rekap pada periode yang sama, ekspor Excel, dan periksa aktivitas pembuatan, pembatalan, serta pencatatan ulang pada Audit Log. Gunakan filter rumah/periode dan bandingkan snapshot **Sebelum** dan **Sesudah**.