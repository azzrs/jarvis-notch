# Rapikan kembali layar utama JARVIS

## Tujuan

Pulihkan komposisi tampilan yang sudah ada: orb biru di tengah, brand dan jam di kiri atas, Vision dan status Online di kanan atas, chat di kiri bawah, serta tombol Float di kanan bawah. Tidak membuat desain baru dan tidak mengubah fungsi suara atau mikrofon.

## Temuan yang sudah diperiksa

- Preview yang terbuka menampilkan orb, header, garis dekoratif, dan tombol bawah; belum mereproduksi seluruh elemen hilang.
- Aturan tampilan memakai ukuran orb tetap 380 px, inti 220 px, dan posisi absolut. File tampilan belum memiliki aturan penyesuaian ukuran layar.
- Preview yang diperiksa menggunakan ukuran berbeda dari area preview pengguna, sehingga hasilnya belum memastikan masalah pada ukuran layar pengguna.

## Langkah perbaikan

1. **Konfirmasi tampilan pada ukuran yang terdampak.** Periksa pada area 914 × 625 dan bandingkan riwayat tampilan sebelum perbaikan suara. Gunakan susunan lama sebagai acuan, tanpa membatalkan perbaikan suara.
2. **Rapikan orb dan dekorasi.** Pertahankan orb tepat di tengah dengan ukuran yang menyesuaikan ruang tersedia. Selaraskan cincin dan garis dekoratif agar tidak bertabrakan dengan header atau tombol bawah.
3. **Rapikan bagian atas.** Pertahankan brand dan jam di kiri, tombol serta Online di kanan. Sesuaikan jarak dan susunan saat ruang menyempit agar tidak bertumpuk atau terpotong.
4. **Amankan panel dan kontrol.** Pertahankan posisi tombol chat dan Float. Batasi panel chat, panel privasi, serta pesan error agar tetap di dalam layar. Rapikan urutan lapisan hanya jika pemeriksaan menunjukkan elemen tertutup.
5. **Periksa hasil di layar berjalan.** Pastikan orb tetap terpusat, elemen penting terlihat, tombol dapat diklik, dan panel chat/privasi tidak keluar layar. Periksa tampilan setelah memuat ulang serta pada layar lebar dan sempit.

## Batas perubahan

- Tetap memakai warna, font, orb, dan efek JARVIS yang sekarang.
- Tidak mengubah logika mic, suara, AI, kamera, peta, atau penyimpanan.
- Tidak menambah elemen atau fitur baru.

## Detail teknis

- Perubahan utama di `src/styles.css`; penyesuaian struktur tampilan di `src/routes/index.tsx` hanya bila diperlukan.
- Pisahkan pemusatan orb dari transform animasinya bila hasil pemeriksaan menunjukkan konflik.
- Gunakan aturan ukuran berbasis lebar dan tinggi viewport, termasuk ruang aman untuk header dan kontrol bawah.
- Pertahankan pemuatan font melalui head dokumen; jangan mengembalikan impor font jarak jauh ke CSS.
- Validasi error kompilasi dan browser sesudah perubahan, serta uji interaksi panel tanpa mengubah fungsi suara.