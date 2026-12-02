# Snake & Ladder Party — Game Plan & UI/UX

**Versi:** 1.0 | **Status:** Draft pengembangan | **Target:** Web/PWA, mobile-first

## 1. Visi produk
Game ular tangga klasik yang ringan, mudah dipelajari, dan seru dimainkan bersama teman. Strategi berasal dari pilihan bidak, bukan dari power-up atau ekonomi game.

## 2. Spesifikasi
| Parameter | Ketentuan |
|---|---|
| Pemain | 2–4 |
| Bidak per pemain | 1–4, jumlah sama untuk semua pemain dalam satu pertandingan |
| Papan | 10 × 10, kotak 1–100, jalur zigzag |
| Dadu | Satu dadu, angka 1–6 |
| Mode | Simple dan Challenge |
| Jenis permainan | Local, vs Bot, Private Room, Quick Match |
| Kemenangan | Seluruh bidak pemain mencapai kotak 100 |

## 3. Aturan permainan
| Aturan | Simple | Challenge |
|---|---|---|
| Keluar base | Semua angka; masuk ke kotak sesuai hasil dadu | Wajib angka 6; masuk ke kotak 1 |
| Giliran tambahan | Tidak | Ya, setiap mendapat 6 |
| Bidak aktif | Bergerak sesuai hasil dadu | Bergerak sesuai hasil dadu |
| Ular dan tangga | Otomatis saat mendarat | Otomatis saat mendarat |
| Finish | Angka tepat | Angka tepat |

### Aturan bersama
- Semua bidak mulai di base (posisi 0).
- Setelah mengocok dadu, pemain memilih tepat satu bidak yang valid. Jika hanya satu pilihan, UI boleh menjalankannya otomatis.
- Pada Challenge, hasil 6 dapat digunakan untuk mengeluarkan satu bidak atau menggerakkan satu bidak aktif sejauh 6 kotak.
- Jika tidak ada langkah valid, giliran dilewati; bonus giliran Challenge tetap berlaku jika hasilnya 6.
- Jika hasil dadu melebihi jarak ke kotak 100, bidak tersebut tidak dapat dipilih.
- Bidak yang mencapai 100 tidak dapat digerakkan lagi.
- Beberapa bidak boleh menempati kotak yang sama; tidak ada mekanisme menendang lawan.
- Ular dan tangga hanya aktif ketika bidak mendarat tepat di titik awalnya, bukan ketika melewatinya.
- Pertandingan berakhir segera ketika seluruh bidak seorang pemain finish.
- Urutan awal pemain diacak oleh game engine.

### Papan awal
Tangga: 3→22, 8→30, 20→41, 39→60, 56→79, 71→92.

Ular: 98→76, 87→53, 64→36, 47→26, 31→14.

Konfigurasi disimpan sebagai data, bukan hardcode pada UI. Titik akhir tidak boleh menjadi titik awal ular/tangga lain pada papan MVP.

### Alur giliran
`WAIT_ROLL → ROLLING → WAIT_MOVE → MOVING → RESOLVE_TILE → CHECK_WIN → NEXT_TURN / WAIT_ROLL / GAME_OVER`

## 4. Jenis permainan
- **Local Multiplayer:** 2–4 orang bergantian menggunakan satu perangkat.
- **Play vs Bot:** satu manusia melawan 1–3 bot. Bot memilih langkah valid dengan prioritas finish, tangga, lalu kemajuan posisi; menghindari ular bila memungkinkan.
- **Private Room:** host membuat room, membagikan kode/link, menentukan mode dan jumlah bidak, lalu memulai saat semua pemain siap.
- **Quick Match:** matchmaking berdasarkan mode dan jumlah bidak; fitur setelah MVP.

## 5. UI/UX
### Arah visual
Playful Modern Board Game: papan 2D dengan bidak bergaya 3D ringan, sudut membulat, animasi lembut, kontras jelas, dan antarmuka tanpa dekorasi berlebihan.

| Token | Nilai |
|---|---|
| Background | #132E36 |
| Surface | #203F47 |
| Primary | #327E69 |
| Accent | #E8BD66 |
| Board | #F6EFCE |
| Merah | #E65355 |
| Biru | #4389E9 |
| Hijau | #39A66B |
| Kuning | #E7AD31 |
| Heading | Fredoka Bold |
| Body | Nunito |

### Navigasi
```mermaid
flowchart TD
 H[Home] --> S[Game Setup]
 H --> J[Join Room]
 H --> T[Settings]
 S --> L[Room Lobby - Online]
 S --> G[Game Board - Offline]
 J --> L
 L --> G
 G --> R[Result]
 R --> S
 R --> H
```

### 5.1 Home
```text
┌──────────────────────────┐
│ Avatar · Guest     ⚙     │
│                          │
│     SNAKE & LADDER       │
│          PARTY           │
│                          │
│      QUICK MATCH         │
│      PRIVATE ROOM        │
│      PLAY VS BOT         │
│      LOCAL MULTIPLAYER   │
│                          │
│       Cara Bermain       │
└──────────────────────────┘
```
### 5.2 Game Setup
```text
┌──────────────────────────┐
│ ‹       GAME SETUP       │
│ Mode                     │
│ [ Simple ] [ Challenge ] │
│ Jumlah pemain            │
│ [ 2 ]    [ 3 ]    [ 4 ]  │
│ Bidak per pemain         │
│ [ 1 ] [ 2 ] [ 3 ] [ 4 ]  │
│ Total bidak: 8           │
│ Papan: 10 × 10           │
│      [ START GAME ]      │
└──────────────────────────┘
```
Tampilkan penjelasan aturan mode secara langsung. Default: Simple, 4 pemain, 2 bidak. Untuk private room tombol berubah menjadi Create Room.

### 5.3 Room Lobby
```text
┌──────────────────────────┐
│ ‹       PRIVATE ROOM     │
│ Kode: ABC123 [Copy]      │
│ [ Bagikan undangan ]     │
│ P1 Host          Ready  │
│ P2               Ready  │
│ P3               Waiting│
│ P4               Empty  │
│ Challenge · 2 bidak      │
│        [ START ]         │
└──────────────────────────┘
```
Host mengatur konfigurasi. Pemain lain melihat aturan dan menekan Ready. Start hanya aktif jika jumlah pemain sesuai dan semua siap.

### 5.4 Game Board
```text
┌──────────────────────────┐
│ ‹  CHALLENGE MODE    ⚙   │
│ P1 🔴 0/2   P2 🔵 1/2    │
│ P3 🟢 0/2   P4 🟡 0/2    │
│ ┌──────────────────────┐ │
│ │100 99 ...         91 │ │
│ │ 81 82 ...         90 │ │
│ │                      │ │
│ │   ULAR & TANGGA      │ │
│ │   PAPAN 10 × 10      │ │
│ │                      │ │
│ │  1  2 ...         10 │ │
│ └──────────────────────┘ │
│ Giliran: P1       [⚅]    │
│ [ Bidak 1 ] [ Bidak 2 ]  │
│       [ ROLL DICE ]      │
└──────────────────────────┘
```
- Kartu pemain menunjukkan warna, nama, jumlah finish, serta status base/posisi tiap bidak.
- Highlight pemain aktif dan bidak valid; tampilkan preview tujuan sebelum memilih.
- Bidak yang bertumpuk ditampilkan dengan offset atau indikator jumlah, serta pilihan melalui panel bidak.
- Tombol roll dinonaktifkan saat animasi, pemilihan bidak, atau giliran lawan.
- Pesan kontekstual: “Butuh angka 6”, “Pilih bidak”, “Naik tangga!”, “Turun ular!”, “Giliran tambahan!”.
- Mobile portrait: papan memenuhi lebar layar, kontrol berada di bawah. Desktop: papan di tengah, panel pemain di sisi kanan.
- Gunakan label/nomor bidak selain warna, target sentuh minimal 44 px, serta opsi reduced motion.

### 5.5 Result
Piala, nama pemenang, jumlah giliran, jumlah ular/tangga yang dilalui, progress finish setiap pemain, tombol Rematch dan Main Menu. Pemain yang belum finish tidak diberi ranking final yang menyesatkan; tampilkan progress mereka.

### 5.6 Settings
Musik, SFX, getaran jika didukung, kecepatan animasi, reduced motion, dan aturan permainan. Konfirmasi sebelum meninggalkan pertandingan.

## 6. Animasi dan audio
| Event | Feedback |
|---|---|
| Roll | Dadu berputar dan memantul |
| Move | Bidak melompat per kotak |
| Ladder | Bidak naik mengikuti tangga |
| Snake | Bidak meluncur mengikuti ular |
| Angka 6 Challenge | Glow dan pesan bonus |
| Finish | Bintang dan suara sukses |
| Win | Confetti dan piala |
| Turn change | Highlight kartu pemain |

Quick emoji (😂 😭 😡 😎 👏) dapat ditambahkan setelah multiplayer stabil, dengan rate limit.

## 7. Arsitektur teknis
- Frontend: React, Vite, TypeScript, Tailwind CSS.
- Rendering: SVG responsif; tidak membutuhkan engine 3D.
- Animasi: CSS atau Framer Motion; audio: Howler.js.
- Backend: Node.js + Socket.IO; SQLite untuk data persisten.
- PWA: manifest, service worker, cache aset offline. Mode online tetap memerlukan internet.
- Deployment: PM2 atau Docker, reverse proxy/tunnel HTTPS. Untuk STB HG860P, prioritaskan aset kecil, satu proses server, dan uji RAM/CPU serta kapasitas koneksi sebelum menentukan batas room.
- Game engine berupa modul TypeScript murni yang dapat dipakai frontend offline dan backend online.

### Model data
```ts
type Mode = 'simple' | 'challenge';
type Pawn = { id: string; position: number }; // 0 base, 100 finish
type Player = { id: string; name: string; color: string; pawns: Pawn[]; isBot: boolean };
type GameState = {
  id: string; mode: Mode; players: Player[];
  currentPlayerId: string; dice: number | null;
  phase: 'WAIT_ROLL' | 'WAIT_MOVE' | 'GAME_OVER';
  winnerId: string | null; revision: number;
};
```
Room menyimpan kode, host, konfigurasi, daftar pemain, status ready, dan status pertandingan. Simpan hasil pertandingan dan snapshot bila diperlukan untuk pemulihan.

### Realtime events
| Client → Server | Server → Client |
|---|---|
| room:create / room:join | room:state |
| player:ready / game:start | game:state |
| game:roll | game:rolled |
| game:move (pawnId, revision) | game:moved / game:state |
| game:reconnect | game:state |
| game:rematch | room:state |

Server menentukan hasil dadu, memvalidasi giliran dan langkah, serta menolak request duplikat/stale. Jangan menerima posisi atau hasil dadu dari client. Gunakan session token untuk reconnect, validasi input, dan rate limit. Animasi hanya representasi state server, bukan sumber kebenaran.

### Timeout dan reconnect (usulan)
Timer giliran online 30 detik, configurable. Jika timeout, server mengocok atau memilih langkah valid otomatis. Pemain terputus dapat kembali menggunakan session token; bot sementara dapat mengambil alih setelah masa tenggang 60 detik. Kebijakan ini perlu dikonfirmasi sebelum implementasi.

## 8. Roadmap
1. Core engine: papan, aturan dua mode, multi-bidak, unit test.
2. UI: Home, Setup, Board, Result, Settings; responsive dan animasi.
3. Offline: local multiplayer, bot, penyimpanan pengaturan.
4. Online: private room, ready, server-authoritative state, reconnect.
5. QA, optimasi STB, deployment HTTPS, PWA.
6. Post-MVP: Quick Match, emoji, profil, statistik, leaderboard, skin dan tema papan.

## 9. Acceptance criteria / QA
- [ ] Seluruh kombinasi 2–4 pemain × 1–4 bidak × 2 mode berjalan.
- [ ] Simple dapat keluar base dengan angka 1–6 tanpa bonus giliran.
- [ ] Challenge tidak dapat keluar base dengan angka selain 6; angka 6 masuk kotak 1 atau menggerakkan bidak aktif.
- [ ] Challenge memberikan bonus giliran setelah angka 6.
- [ ] Pemain tidak dapat memilih bidak lawan, bidak finish, atau langkah yang melebihi 100.
- [ ] Tidak ada langkah valid: giliran diproses sesuai aturan.
- [ ] Ular/tangga hanya aktif saat mendarat tepat.
- [ ] Bidak bertumpuk tetap dapat dibedakan dan dipilih.
- [ ] Kemenangan hanya terjadi setelah seluruh bidak pemain finish.
- [ ] Double-click roll/move tidak memproses aksi dua kali.
- [ ] Bot selalu memilih langkah valid.
- [ ] Private room menyinkronkan semua perangkat; reconnect tidak menggandakan pemain.
- [ ] Rematch mereset semua posisi, dadu, dan pemenang.
- [ ] Layout berfungsi pada HP kecil dan desktop; kontrol dapat digunakan tanpa bergantung pada warna.
- [ ] Local mode dapat dimainkan offline setelah aset PWA tersedia.

## 10. Keputusan yang perlu dikonfirmasi
Permintaan utama menetapkan 1–4 bidak, satu dadu, dan syarat angka 6 pada Challenge. Detail lain merupakan usulan desain: jumlah pemain 2–4, papan 100 kotak, jumlah bidak seragam, masuk kotak 1 pada Challenge, bonus giliran setiap 6, finish angka tepat, semua bidak wajib finish, tanpa menendang lawan, dan konfigurasi timeout/reconnect. Durasi pertandingan perlu diuji khususnya pada Challenge dengan 4 bidak per pemain.

Dokumen ini adalah spesifikasi dan wireframe tekstual, bukan aplikasi yang sudah dibangun atau prototype interaktif. Prioritaskan core gameplay sebelum fitur sosial atau monetisasi.
