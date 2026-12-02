# Deploy STB — Snake & Ladder Party

Server private room membutuhkan Node.js. Di STB Erik, Node 24 sudah dipakai untuk Quiz Arena; gunakan Node yang sama bila tersedia.

## Contoh langkah

```bash
git clone https://github.com/shandiegoerik/snake-ladder-party.git /var/www/ers-corp.my.id/private/snake-ladder-party
cd /var/www/ers-corp.my.id/private/snake-ladder-party
npm ci --omit=dev
PORT=3310 HOST=127.0.0.1 DB_PATH=/var/www/ers-corp.my.id/private/snake-ladder-data/snake-ladder.sqlite npm start
```

Verifikasi lokal di STB:

```bash
curl http://127.0.0.1:3310/health
```

## systemd contoh

```ini
[Unit]
Description=Snake & Ladder Party
After=network.target

[Service]
WorkingDirectory=/var/www/ers-corp.my.id/private/snake-ladder-party
ExecStart=/opt/node24/bin/node server.js
Environment=PORT=3310
Environment=HOST=127.0.0.1
Environment=DB_PATH=/var/www/ers-corp.my.id/private/snake-ladder-data/snake-ladder.sqlite
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
```

Sesuaikan path Node dan user dengan kondisi STB. Pastikan folder data bisa ditulis user service.

## nginx contoh subpath

```nginx
location /snake-ladder/ {
    proxy_pass http://127.0.0.1:3310/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

Dengan `proxy_pass` ber-trailing slash, prefix `/snake-ladder/` diteruskan sebagai `/` ke Node. Client menghitung path Socket.IO dari URL halaman, jadi subpath tetap bekerja.

Setelah deploy, uji dua perangkat: buat room, join dari HP kedua, Ready, Start, roll, pilih bidak, lalu reconnect salah satu HP.
