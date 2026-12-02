# UBee Market — From Students, For Students.

MVP/prototipe independen untuk mahasiswa UIB, antarmuka Indonesia, tema oranye yang playful. Bukan layanan resmi UIB dan belum dideploy. Jangan gunakan KTM, identitas, atau transaksi asli dalam mode demo.

## 1. Demo lokal
Buka `index.html` lewat server lokal (misalnya `python -m http.server 8000` dari folder ini, lalu http://localhost:8000). Versi HTML mandiri juga tersedia terpisah. Tidak perlu dependensi atau API key. Kamu bisa klik tombol demo cepat, atau masuk lewat form login dengan kredensial berikut:

| Role | Email | Password |
|---|---|---|
| Mahasiswa | `mahasiswa@demo.ubee` | `mahasiswa123` |
| Seller | `seller@demo.ubee` | `seller123` |
| Developer | `developer@demo.ubee` | `developer123` |

Untuk beralih peran, Akun → Keluar → Masuk dengan akun lain. Panel Developer → Akun juga bisa mengubah role akun mahasiswa ↔ seller. Data contoh dan pesanan disimpan di browser; data antar perangkat tidak tersinkron. Delapan produk contoh telah diberi label. Demo KTM hanya menyimpan penanda unggahan; jangan unggah KTM asli. Filter demo berbasis kata dan menahan setiap foto, bukan AI.

Uji cepat: masuk sebagai **Mahasiswa terverifikasi** (atau daftar akun baru), masukkan produk contoh ke keranjang, checkout dengan titik temu, pilih COD, konfirmasi. Keluar, masuk **Penjual contoh**, buka Pesanan masuk, konfirmasi lalu lanjutkan status. Masuk kembali sebagai mahasiswa untuk cek pesanan. Masuk sebagai **Developer** untuk meninjau log/moderasi dan mengubah role akun lewat Panel Developer → Akun. Uji Seller Center dengan membuat toko dan produk, misalnya produk aman atau nama `joki ujian` untuk simulasi pemblokiran. Chat demo mengambil hasil dari katalog lokal, tidak memesan otomatis.

## 2. Supabase (sudah terhubung)

Proyek: `azmefpbcbcbamrlpkfbd` (region `ap-south-1`). Integrasi yang sudah diterapkan dan diuji:

- Schema, RLS, trigger signup, RPC transaksi pesanan, private bucket `ktm-private` dan `market-private`.
- Edge Function `market` aktif dengan `verify_jwt = true`.
- Secrets `UBEE_ORIGIN`, `UBEE_MODERATION_MODE`, `UBEE_AI_MODEL`.
- Auth Site URL `http://localhost:8000` dan redirect lokal yang diizinkan.
- Grant `service_role` untuk seluruh tabel/sequence/function (tanpa ini Edge Function tidak bisa membaca data).
- Akun developer dan satu akun mahasiswa uji.

### 2.1 Menjalankan aplikasi

```bash
cd ubee-market
python3 -m http.server 8000
```

Buka <http://localhost:8000>. Mode live aktif otomatis karena `config.js` sudah berisi Project URL dan publishable key. Jangan buka lewat `file://`; auth redirect dan CORS membutuhkan HTTP.

### 2.2 Akun

| Peran | Email | Catatan |
|---|---|---|
| Developer | `suciasmeiranda@gmail.com` | Password sementara diberikan saat setup. Ganti setelah login pertama. |
| Mahasiswa uji | `student@ubee.test` | Akun uji yang sudah disetujui; aman dipakai untuk mencoba checkout. |

Registrasi mandiri tetap lewat form daftar. Konfirmasi email wajib; setelah tautan diklik, aplikasi otomatis menangkap `access_token` dari hash URL dan membuka halaman verifikasi KTM. Akun baru berstatus `pending` sampai developer menyetujui KTM.

Untuk membuat/mengatur ulang akun developer:

```bash
node scripts/create-developer.mjs --email you@example.com
# Password dibuat otomatis dan dicetak sekali. Tambahkan --password "..." bila ingin menentukan sendiri.
```

Script ini membuat akun auth terkonfirmasi, menunggu trigger membuat profil, lalu menetapkan `role=developer` dan `status=approved`. Jangan memberikan role developer lewat metadata signup.

### 2.3 Secrets Edge Function

```bash
supabase secrets set \
  UBEE_ORIGIN='*' \
  UBEE_MODERATION_MODE=auto \
  UBEE_AI_MODEL=gpt-4.1-mini \
  --remote=azmefpbcbcbamrlpkfbd --yes
```

- `UBEE_ORIGIN`: origin frontend. Gunakan `*` saat lokal; ganti dengan domain produksi setelah deploy.
- `UBEE_MODERATION_MODE`:
  - `auto` (default): pakai AI bila `OPENAI_API_KEY` ada; jika tidak, fallback pemeriksaan kata kunci.
  - `ai`: wajib AI; jika AI gagal, konten ditahan (`suspicious`) dan checkout ditolak.
  - `keyword`: selalu pemeriksaan kata kunci, tanpa panggilan AI.
- `OPENAI_API_KEY` opsional. Tanpa key, aplikasi tetap bisa dipakai lewat fallback kata kunci. Foto produk yang diunggah akan ditahan untuk peninjauan developer karena tidak ada pemeriksaan visual. Untuk produksi, set key dan gunakan `UBEE_MODERATION_MODE=ai`.

Service-role key dan URL Supabase disediakan otomatis oleh lingkungan Edge Function; jangan pernah menaruhnya di `config.js`.

### 2.4 Auth

Site URL dan redirect sudah diatur ke:

```
http://localhost:8000
http://localhost:8000/**, http://127.0.0.1:8000/**
http://localhost:3000/**, http://127.0.0.1:3000/**
http://localhost:5500/**, http://127.0.0.1:5500/**
```

Saat deploy produksi, ubah Site URL dan tambahkan domain produksi di Dashboard → Authentication → URL Configuration. Konfirmasi email memakai SMTP bawaan Supabase dengan batas kirim rendah; untuk pemakaian nyata, pasang custom SMTP.

### 2.5 Migration dan deploy

Struktur baru:

```
supabase/
  config.toml
  migrations/20261130000000_init.sql
  migrations/20261202000000_service_role_grants.sql
  functions/market/index.ts
  functions/.env.example
```

- `20261130000000_init.sql` idempoten: aman dijalankan pada proyek baru maupun proyek yang sudah punya schema lama.
- `20261202000000_service_role_grants.sql` memperbaiki grant `service_role` untuk proyek yang sudah terlanjur memakai `schema.sql` lama.
- Untuk proyek baru: `supabase link --project-ref <ref>` lalu `supabase db push`.
- Deploy ulang fungsi setelah mengubah kode:

```bash
supabase functions deploy market \
  --remote=azmefpbcbcbamrlpkfbd --use-api --yes
```

`supabase start` (lokal penuh) membutuhkan Docker dan memakai `supabase/config.toml`; konfigurasi remote tidak terpengaruh.

### 2.6 Pemeriksaan dan pengujian

```bash
npm run check   # health check project, schema, grant, function, auth, secrets
npm run e2e     # E2E nyata: KTM -> verifikasi -> toko -> produk -> checkout -> status -> ulasan
```

`npm run e2e` membuat tiga akun sementara, menjalankan seluruh alur, lalu menghapus akun, data, dan file storage-nya. Script membutuhkan access token Supabase CLI (Keychain) atau `SUPABASE_ACCESS_TOKEN`.

Untuk smoke test frontend live:

```bash
npm install
UBEE_STUDENT_EMAIL=... UBEE_STUDENT_PASSWORD=... \
UBEE_DEV_EMAIL=... UBEE_DEV_PASSWORD=... \
node scripts/live-smoke.mjs
```

Chrome/Chromium harus terpasang. Secara default script memakai Chrome di macOS; set `CHROME_PATH` bila lokasinya berbeda.

### 2.7 Catatan moderasi

Semua publikasi produk/toko/pesan/ulasan dan teks titik temu melewati gate moderasi. Dalam mode `auto` tanpa `OPENAI_API_KEY`, pemeriksaan memakai kata kunci: teks bersih lolos, kata kunci terlarang diblokir, dan foto ditahan. Ini cukup untuk demo, bukan pengganti moderasi AI/OCR untuk produksi. Dalam mode `ai`, kegagalan layanan AI menahan konten (fail closed).

## 3. Role & akses

| Role | Tujuan utama | Akses utama | Batasan |
|---|---|---|---|
| `mahasiswa` | Pembeli terverifikasi | Katalog, wishlist, keranjang, checkout, pesanan, chat, laporan/banding | Tidak bisa mengelola toko/produk; tidak bisa panel developer |
| `seller` | Penjual terverifikasi | Semua akses mahasiswa + Seller Center, toko/produk, pesanan masuk, usulkan titik temu, majukan status pesanan | Tidak bisa panel developer; tidak bisa verifikasi/tindak akun |
| `developer` | Pengelola/staf teknis | Mewarisi akses admin: verifikasi KTM, moderasi, laporan, banding, akun, toko/produk bermasalah, audit KTM | Tidak bisa checkout/membeli; tidak bisa mengelola Seller Center sendiri; tidak bisa mengubah role dirinya sendiri |

Catatan: akun baru default `mahasiswa`. Role `seller` diberikan oleh developer melalui **Panel Developer → Akun → Jadi seller/Jadi mahasiswa**. Role `developer` hanya diberikan manual lewat SQL oleh pemilik proyek.

## 4. Arsitektur
- Frontend HTML/CSS/JavaScript responsif tanpa build. Dua mode terpisah; mode live aktif bila konfigurasi Supabase lengkap.
- Tampilan memakai layout sidebar + topbar untuk pengguna yang sudah disetujui, dan header publik terpusat untuk halaman masuk/daftar. Beranda memakai bento hero, rail kategori horizontal, dan toolbar katalog. Animasi masuk/hover/tekan dimatikan otomatis saat `prefers-reduced-motion` aktif.
- Auth Supabase + PostgreSQL. RLS aktif, akses tabel langsung oleh klien ditolak kecuali pembacaan message aman untuk peserta yang sah via RLS. Edge memakai `service_role` untuk semua data aplikasi dan memeriksa JWT, status, role, kepemilikan, validasi input. Edge menegakkan role: seller-only untuk toko/produk/status pesanan, mahasiswa/seller untuk checkout, developer-only untuk aksi admin/moderasi/set role. Order menggunakan transaksi SQL dan row locks; harga dan stok diambil dari database. Wishlist/keranjang tersimpan per akun di browser, belum sinkron lintas perangkat. Konfirmasi email mengembalikan token di hash; frontend menangkapnya, menyimpan sesi, lalu membersihkan URL.
- KTM dan foto marketplace di private bucket. Edge membuat signed URL 60 detik setelah otorisasi; tidak ada URL permanen publik. Akses KTM administrator dicatat di audit. URL sementara tetap bearer URL hingga kedaluwarsa.
- Semua publikasi produk/toko/pesan/ulasan dan teks titik temu melewati gate moderation di Edge. Vision melakukan pembacaan teks gambar secara model-based (belum memakai OCR engine terpisah). Keyword hint dikombinasikan dengan klasifikasi konteks; service gagal → suspicious, bukan safe. Bila `OPENAI_API_KEY` tidak ada dan mode `auto`, dipakai fallback kata kunci (foto ditahan). Keputusan admin terikat versi konten. Konten flagged bisa ditinjau admin; pengguna bisa ajukan banding. Penanganan banding saat ini berupa penandaan ditinjau dan keputusan moderasi manual, belum workflow banding bertingkat.
- Assistant AI mengklasifikasi intent saja; hasil produk, harga, stok, dan status pesanan dibuat berdasarkan query database dan template. Tidak ada order otomatis dari AI. Komplain dan kontak seller melalui menu. Input dan output disaring. Mode demo bukan AI.
- Realtime memakai publication Supabase untuk messages aman, RLS, dan subscription WebSocket di frontend. Koneksi sudah aktif di mode live; pengujian dua browser untuk pesan belum dilakukan.
- COD/direct payment tanpa gateway; tidak ada klaim pembayaran terverifikasi. Titik temu pembeli merupakan usulan; penjual dapat menerima atau mengusulkan titik baru, pembeli menyetujui sebelum confirm.

## 5. Smoke test

### 5.1 E2E Supabase (nyata)

`npm run e2e` sudah lulus terhadap proyek remote. Cakupan: pembuatan akun, login, upload KTM, signed URL KTM, verifikasi developer, pembuatan toko dan produk, moderasi, checkout, transisi status pesanan, pengurangan stok, ulasan, serta penolakan aksi lintas role (mahasiswa tidak bisa verifikasi/ubah role, developer tidak bisa checkout). Data uji dibersihkan di akhir.

### 5.2 Frontend live

`scripts/live-smoke.mjs` sudah lulus di Chrome headless: login mahasiswa, mode live, pembatasan panel developer, halaman akun, auto-login dari hash konfirmasi email, login developer, panel developer, daftar akun, dan tidak ada console error.

`scripts/ui-flow.mjs` juga sudah lulus: produk tampil di beranda, tambah ke keranjang, checkout lewat form, dan pesanan berstatus pending tampil di halaman Pesanan. Script membuat seller/produk sementara lalu membersihkannya.

```bash
npm run live   # butuh UBEE_STUDENT_EMAIL/PASSWORD + UBEE_DEV_EMAIL/PASSWORD
npm run ui     # butuh UBEE_STUDENT_EMAIL/PASSWORD
```

### 5.3 Demo browser

`python tests/smoke.py` (Python Playwright dan Chromium diperlukan; ubah `executable_path` sesuai perangkat). Uji demo dilakukan dengan HTML diinjeksikan dan storage tiruan. Cakupan: visibilitas role, katalog 8 item, checkout, konfirmasi penjual, chat produk, viewport mobile 390 px. `node --check app.js` juga lulus.

Belum diuji: konkurensi checkout multi-pembeli, subscription Realtime dua browser, rate limiting, penetration test, dan moderasi AI dengan `OPENAI_API_KEY` nyata.

## 6. Sebelum produksi (wajib)
- **Ganti password developer** yang dibuat saat setup, dan simpan kredensial di password manager.
- **Batasi CORS**: ganti `UBEE_ORIGIN=*` dengan domain produksi setelah deploy.
- **Custom SMTP**: konfirmasi email bawaan Supabase punya rate limit rendah; pasang SMTP sendiri sebelum pendaftaran nyata.
- **Migrasi role untuk DB existing**: migration baseline sudah idempoten. Jika proyek Supabase punya data lama `student/admin`, buat migration terpisah (ALTER CHECK constraint + update data `student -> mahasiswa`, `admin -> developer`) dan uji di staging sebelum produksi.
- Audit RLS/storage dengan akun anonim, pending, approved, suspended, mahasiswa, seller, dan developer; uji REST/RPC langsung dan mencoba mengakses data/ID lain. Pastikan seller-only action, checkout role, dan `set_role` tidak bisa dibypass.
- Uji upload file berbahaya, verifikasi MIME, EXIF metadata removal, signed URLs, rate limiting, CAPTCHA, replay/idempotency, dan konkurensi. Skema ini starter, bukan sertifikasi keamanan.
- Uji moderasi bilingual terhadap slang, obfuscation, SARA yang sah, gambar bertulisan kecil, dan prompt injection; tambahkan OCR khusus, moderation provider tambahan, aturan confidence, serta kebijakan retensi/penghapusan per kategori. Saat ini bukti konten disimpan untuk peninjauan; belum ada penghapusan otomatis, masa pembatasan otomatis, atau permanent ban workflow. Suspensi manual dapat dipulihkan. Audit perlindungan data mahasiswa dan tinjau pemrosesan teks/gambar oleh vendor AI. KTM tidak dikirim ke AI.
- Tambahkan pagination, rate limits, pembaruan signed URLs, observability, transactional outbox untuk moderation/audit, pengujian race conditions, UI retry dan rekonsiliasi stok, serta verifikasi identitas resmi. Jangan membuka penggunaan nyata sebelum uji tersebut tuntas.
- Tentukan syarat penggunaan, kategori barang/jasa yang dilarang, pedoman komunitas, privasi, masa retensi, kewenangan admin/developer, dan prosedur keluhan/banding dengan persetujuan institusi.
