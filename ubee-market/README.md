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

## 2. Supabase (kode integrasi, belum diuji terhadap proyek nyata)
1. Buat proyek Supabase baru, aktifkan email/password auth dan konfirmasi email. Jalankan `supabase/schema.sql` satu kali di SQL Editor. Trigger signup membutuhkan metadata `name`, `npm`, `program`; duplikasi NPM ditolak oleh unique constraint. Jangan gunakan proyek produksi untuk uji awal.
2. Install Supabase CLI, login dan link proyek (`supabase link --project-ref YOUR_PROJECT_REF`). Jalankan `supabase functions deploy market`. Bila gateway verifikasi JWT tidak kompatibel dengan signing key proyek, gunakan konfigurasi gateway sesuai dokumentasi Supabase; fungsi ini tetap memanggil `auth.getUser(token)` sebelum semua aksi. Jangan menonaktifkan pemeriksaan di dalam fungsi.
3. Set secrets server: `supabase secrets set OPENAI_API_KEY=YOUR_KEY UBEE_AI_MODEL=gpt-4.1-mini UBEE_ORIGIN=https://YOUR_WEB_ORIGIN`. URL dan service-role key Supabase disediakan lingkungan Edge Function; tidak boleh di frontend. Model dapat diganti ke model multimodal kompatibel Responses API. Jika AI tidak tersedia konten baru ditahan, dan operasi checkout dengan teks titik temu gagal tertutup.
4. Isi `config.js` dengan Project URL dan anon/publishable key yang sesuai (bukan service role). Jalankan melalui HTTPS pada penyedia static hosting. Agar auth email confirmation kembali ke aplikasi, atur Site URL dan redirect yang diizinkan di dashboard Auth. Sesudah konfirmasi email, pengguna login dan mengunggah KTM kembali. Tidak ada foto KTM yang disimpan sementara dalam browser untuk proses konfirmasi email.
5. Buat akun developer melalui registrasi dengan NPM administratif unik yang ditetapkan pengelola (bukan NPM mahasiswa lain). Verifikasi identitas developer secara offline. Pemilik proyek harus menjalankan SQL berikut menggunakan UUID yang benar:
   ```sql
   update public.profiles set role='developer',status='approved' where id='YOUR_DEVELOPER_UUID';
   ```
   Jangan memberikan peran developer melalui metadata signup. Role baru otomatis `mahasiswa`; developer menetapkan `seller` lewat panel Developer → Akun (tombol "Jadi seller"/"Jadi mahasiswa"). Developer mewarisi akses admin, tidak dapat memesan, dan tidak dapat mengubah role dirinya sendiri lewat aplikasi. Developer harus memeriksa KTM terhadap data resmi mahasiswa UIB sebelum mengesahkan. Tidak tersedia integrasi SIA/MyPortal atau portal mahasiswa UIB.
6. Katalog live mulai kosong (tidak memasukkan identitas dummy ke database nyata). Buat akun uji yang disetujui, toko dan produk uji. DBA dapat menandai item uji `sample=true` jika perlu; hindari data pribadi nyata. Cek seluruh skenario berikut sebelum pilot.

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
- Auth Supabase + PostgreSQL. RLS aktif, akses tabel langsung oleh klien ditolak kecuali pembacaan message aman untuk peserta yang sah via RLS. Edge memeriksa JWT, status, role, kepemilikan, validasi input. Edge menegakkan role: seller-only untuk toko/produk/status pesanan, mahasiswa/seller untuk checkout, developer-only untuk aksi admin/moderasi/set role. Order menggunakan transaksi SQL dan row locks; harga dan stok diambil dari database. Wishlist/keranjang tersimpan per akun di browser, belum sinkron lintas perangkat.
- KTM dan foto marketplace di private bucket. Edge membuat signed URL 60 detik setelah otorisasi; tidak ada URL permanen publik. Akses KTM administrator dicatat di audit. URL sementara tetap bearer URL hingga kedaluwarsa.
- Semua publikasi produk/toko/pesan/ulasan melewati gate moderation di Edge. Vision melakukan pembacaan teks gambar secara model-based (belum memakai OCR engine terpisah). Keyword hint dikombinasikan dengan klasifikasi konteks; service gagal → suspicious, bukan safe. Keputusan admin terikat versi konten. Konten flagged bisa ditinjau admin; pengguna bisa ajukan banding. Penanganan banding saat ini berupa penandaan ditinjau dan keputusan moderasi manual, belum workflow banding bertingkat.
- Assistant AI mengklasifikasi intent saja; hasil produk, harga, stok, dan status pesanan dibuat berdasarkan query database dan template. Tidak ada order otomatis dari AI. Komplain dan kontak seller melalui menu. Input dan output disaring. Mode demo bukan AI.
- Realtime memakai publication Supabase untuk messages aman, RLS, dan subscription WebSocket di frontend. Integrasi belum diuji live.
- COD/direct payment tanpa gateway; tidak ada klaim pembayaran terverifikasi. Titik temu pembeli merupakan usulan; penjual dapat menerima atau mengusulkan titik baru, pembeli menyetujui sebelum confirm.

## 5. Smoke test
`python tests/smoke.py` (Python Playwright dan Chromium diperlukan; ubah `executable_path` sesuai perangkat). Uji dilakukan dalam Chromium dengan HTML diinjeksikan dan storage tiruan karena navigasi browser lingkungan build memblokir URL.

Cakupan saat ini: visibilitas role (mahasiswa tidak punya Seller Center, seller punya, developer punya panel Developer tanpa Toko Saya), katalog 8 item, checkout, konfirmasi penjual, chat produk, viewport mobile 390 px, dan tidak ada error browser. `node --check app.js` juga lulus.

Belum ada pengujian integrasi Supabase/AI, SQL migration, concurrency, security penetration, maupun end-to-end dengan proyek nyata.

## 6. Sebelum produksi (wajib)
- **Migrasi role untuk DB existing**: `schema.sql` cocok untuk proyek baru. Jika proyek Supabase sudah punya data lama `student/admin`, buat migrasi terpisah (ALTER CHECK constraint + update data `student -> mahasiswa`, `admin -> developer`) dan uji di staging sebelum produksi.
- Audit RLS/storage dengan akun anonim, pending, approved, suspended, mahasiswa, seller, dan developer; uji REST/RPC langsung dan mencoba mengakses data/ID lain. Pastikan seller-only action, checkout role, dan `set_role` tidak bisa dibypass.
- Uji upload file berbahaya, verifikasi MIME, EXIF metadata removal, signed URLs, rate limiting, CAPTCHA, replay/idempotency, dan konkurensi. Skema ini starter, bukan sertifikasi keamanan.
- Uji moderasi bilingual terhadap slang, obfuscation, SARA yang sah, gambar bertulisan kecil, dan prompt injection; tambahkan OCR khusus, moderation provider tambahan, aturan confidence, serta kebijakan retensi/penghapusan per kategori. Saat ini bukti konten disimpan untuk peninjauan; belum ada penghapusan otomatis, masa pembatasan otomatis, atau permanent ban workflow. Suspensi manual dapat dipulihkan. Audit perlindungan data mahasiswa dan tinjau pemrosesan teks/gambar oleh vendor AI. KTM tidak dikirim ke AI.
- Tambahkan pagination, rate limits, pembaruan signed URLs, observability, transactional outbox untuk moderation/audit, pengujian race conditions, UI retry dan rekonsiliasi stok, serta verifikasi identitas resmi. Jangan membuka penggunaan nyata sebelum uji tersebut tuntas.
- Tentukan syarat penggunaan, kategori barang/jasa yang dilarang, pedoman komunitas, privasi, masa retensi, kewenangan admin/developer, dan prosedur keluhan/banding dengan persetujuan institusi.
