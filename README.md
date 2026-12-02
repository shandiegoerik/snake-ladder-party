# Snake & Ladder Party

Game ular tangga modern berbasis web/PWA untuk 2-4 pemain. Setiap pemain punya 1-4 bidak, memilih satu bidak valid setelah roll, dan menang saat semua bidaknya mencapai kotak 100.

## Fitur

- Mode **Simple**: semua angka bisa keluar base ke kotak sesuai dadu.
- Mode **Challenge**: keluar base wajib angka 6 ke kotak 1.
- Angka **6** memberi satu kocokan tambahan di kedua mode.
- **Tabrakan**: bidak yang mendarat di kotak bidak lawan mengirim bidak lawan kembali ke base dan mendapat satu kocokan tambahan.
- **Kotak benefit ★**: 4 kotak benefit berlogo bintang besar tersebar acak setiap pertandingan, menghindari titik awal/akhir ular dan tangga. Mendarat tepat di kotak benefit membuat pemain memutar roda benefit: Perisai Anti-Tabrak, Kunci Tangga (tidak bisa naik satu kali), Anti-Ular (tidak bisa turun satu kali), Dadu ×2 (kocokan berikutnya angkanya dikali 2), atau Mundur (kocokan berikutnya bergerak mundur sesuai angka dadu).
- **Local Multiplayer**: 2-4 orang bergantian di satu perangkat.
- **Play vs Bot**: 1 manusia melawan 1-3 bot. Bot memprioritaskan finish, tangga, tabrakan, benefit, posisi terbaik, dan menghindari ular bila memungkinkan.
- **Private Room**: host membuat room, membagikan kode/link, pemain Ready, lalu server menentukan dadu dan memvalidasi langkah.
- Papan 10×10 zigzag dengan tangga dan ular MVP dari plan.
- Bidak bertumpuk ditampilkan dengan offset dan label nomor, bukan hanya warna.
- PWA: aset lokal dicache untuk mode offline setelah halaman pernah dimuat.
- Settings: musik, SFX, getaran, kecepatan animasi, dan reduced motion.

Quick Match sengaja belum diaktifkan karena plan menempatkannya setelah MVP.

## Jalankan lokal

```bash
npm install
npm start
```

Buka `http://localhost:3310`.

Untuk tes:

```bash
npm test
```

## GitHub Pages vs server online

File statis di root repo bisa disajikan GitHub Pages untuk mode lokal dan bot. Private room membutuhkan server Node.js + Socket.IO, jadi GitHub Pages saja tidak bisa menjalankan room online. Jalankan `server.js` di STB/VPS untuk mengaktifkan private room publik.

## Struktur

- `engine.js` — game engine murni yang dipakai browser dan server.
- `app.js` — UI, animasi, bot lokal, PWA, dan client private room.
- `server.js` — static server + Socket.IO private room authoritative.
- `tests/` — tes aturan engine dan sinkronisasi private room.
- `docs/PLAN_SNAKE_LADDER.md` — plan awal dari Erik.
- `docs/ACCEPTANCE.md` — pemetaan acceptance criteria.
- `docs/DEPLOY_STB.md` — catatan deploy STB.

## Keputusan implementasi

Plan mengusulkan React/Vite/TypeScript/Tailwind. Implementasi ini memakai JavaScript vanilla + SVG agar aset kecil, cepat di STB, dan mudah disajikan sebagai PWA/GitHub Pages tanpa build step. Engine tetap dipisah sebagai modul murni dan dites terpisah. Timeout giliran dan bot takeover untuk pemain terputus tidak diaktifkan karena plan menyebut kebijakan itu masih perlu dikonfirmasi.
