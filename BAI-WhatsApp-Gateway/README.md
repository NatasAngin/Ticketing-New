# BAI WhatsApp Gateway (experimental)

Gateway terpisah dari Worker Ticketing BAI. Menggunakan Baileys-compatible library, SQLite-backed Durable Object, tanpa VPS dan tanpa R2.

## Cloudflare secrets

Atur dua secrets di Worker `bai-whatsapp-gateway`:

- `ADMIN_TOKEN`: token acak panjang untuk membuka halaman admin dan API.
- `RECIPIENTS`: JSON array nomor tujuan yang diizinkan, format internasional angka saja, contoh `["62812xxxxxxx"]`.

Jangan pernah menyimpan QR, session credentials, atau token di GitHub.

## Admin

Buka URL Worker, masukkan ADMIN_TOKEN, klik Hubungkan WhatsApp, lalu scan QR dari menu WhatsApp > Perangkat tertaut. Halaman hanya menyimpan token dalam sessionStorage tab browser.

## API

Semua endpoint memerlukan `Authorization: Bearer ADMIN_TOKEN`.

- `POST /api/start`
- `GET /api/status`
- `POST /api/send` dengan JSON `{"to":"62812xxxxxxx","text":"..." }`

Nomor tujuan harus tercantum pada secret RECIPIENTS. Endpoint hanya mengirim pesan keluar. Gateway tidak mendaftarkan handler pesan masuk, tidak membaca isi chat untuk diproses, dan tidak menyimpan percakapan.

## Catatan penting

Ini eksperimen tidak resmi berbasis WhatsApp Web. WhatsApp dapat memutus sesi atau membatasi akun. Jangan gunakan akun utama sebelum menerima risiko tersebut. Koneksi ulang memakai Durable Object alarm sebagai upaya terbaik, bukan jaminan selalu online. Uji dahulu dengan nomor sendiri. QR dan token adalah rahasia.

Build mengambil WebAssembly bridge dari dependency npm saat proses CI/build.
