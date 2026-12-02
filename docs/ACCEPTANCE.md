# Acceptance — Snake & Ladder Party

Status implementasi MVP:

- [x] Seluruh kombinasi 2-4 pemain × 1-4 bidak × 2 mode berjalan — disimulasikan bot di `tests/engine.test.js`.
- [x] Simple dapat keluar base dengan angka 1-6 — tes engine.
- [x] Challenge tidak dapat keluar base dengan angka selain 6; angka 6 masuk kotak 1 atau menggerakkan bidak aktif — tes engine.
- [x] Angka 6 memberikan satu kocokan tambahan di Simple dan Challenge — tes engine.
- [x] Tabrakan mengirim bidak lawan kembali ke base dan memberi penabrak satu kocokan tambahan — tes engine.
- [x] Empat kotak benefit berlogo bintang besar tersebar acak, menghindari titik awal/akhir ular dan tangga; mendarat di kotak benefit menunggu putaran roda — tes engine.
- [x] Benefit roda bekerja: Perisai Anti-Tabrak mencegah kembali ke base, Kunci Tangga mencegah naik satu kali, Anti-Ular mencegah turun satu kali, Dadu ×2 mengalikan kocokan berikutnya satu kali, Mundur membuat kocokan berikutnya bergerak mundur satu kali — tes engine.
- [x] Pemain tidak dapat memilih bidak lawan, bidak finish, atau langkah yang melebihi 100 — engine hanya mengembalikan legal moves pemain aktif; server menolak giliran/revision salah.
- [x] Tidak ada langkah valid: giliran diproses sesuai aturan — engine `no_moves`, bonus angka 6 tetap berlaku.
- [x] Ular/tangga hanya aktif saat mendarat tepat — tes engine.
- [x] Bidak bertumpuk tetap dapat dibedakan dan dipilih — offset SVG, label nomor, panel bidak, marker tujuan.
- [x] Kemenangan hanya terjadi setelah seluruh bidak pemain finish — tes engine.
- [x] Double-click roll/move tidak memproses aksi dua kali — UI busy state, server revision check dan rate limit.
- [x] Bot selalu memilih langkah valid — bot hanya memilih dari `getLegalMoves`.
- [x] Private room menyinkronkan semua perangkat; reconnect tidak menggandakan pemain — tes Socket.IO dua client + reconnect.
- [x] Rematch mereset semua posisi, dadu, dan pemenang — game baru dibuat dari konfigurasi yang sama.
- [x] Layout berfungsi pada HP kecil dan desktop; kontrol dapat digunakan tanpa bergantung pada warna — responsive CSS, label nomor bidak, target sentuh minimal 44px.
- [x] Local mode dapat dimainkan offline setelah aset PWA tersedia — service worker mencache aset statis.

Belum termasuk MVP:

- Quick Match/matchmaking publik.
- Quick emoji.
- Profil, statistik, leaderboard, skin, dan tema papan.
- Timeout giliran online dan bot takeover setelah disconnect; plan menyebut kebijakan ini perlu dikonfirmasi.
