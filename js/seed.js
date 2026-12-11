export const contohRumah = [
  ['A001', 'Sutrisno', 'Blok A No. 1'],
  ['A002', 'Wahyudi', 'Blok A No. 2'],
  ['A003', 'Bambang Hartono', 'Blok A No. 3'],
  ['A004', 'Eko Purnomo', 'Blok A No. 4'],
  ['A005', 'Dwi Handoko', 'Blok A No. 5'],
  ['B001', 'Teguh Santoso', 'Blok B No. 1'],
  ['B002', 'Ahmad Fauzi', 'Blok B No. 2'],
  ['B003', 'Rudi Hermawan', 'Blok B No. 3'],
  ['B004', 'Yusuf Maulana', 'Blok B No. 4'],
  ['B005', 'Heri Setiawan', 'Blok B No. 5']
].map(([kode, namaKK, alamat]) => ({ kode, namaKK, alamat, aktif: true }));
