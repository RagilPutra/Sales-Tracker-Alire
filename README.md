# Alire — Sales Overview & Tracker

Dashboard internal untuk memantau Net Sales harian Alire terhadap target dan tahun sebelumnya.
Next.js · TypeScript · Tailwind CSS · PostgreSQL biasa (tanpa Supabase) · Railway.

> **Status:** logika kalkulasi, database, dan lapisan API server sudah diuji terhadap PostgreSQL asli.
> `next build`, driver `pg` yang sebenarnya, dan Railway **belum pernah dijalankan** (lihat "Status verifikasi").

## 1. Pemasangan

### Lokal
```bash
npm install                      # menghasilkan package-lock.json; simpan ke repo
cp .env.example .env.local       # isi DATABASE_URL dan INITIAL_MASTER_PASSWORD
npm run migrate                  # membuat tabel + akun Master (sekali; aman diulang)
npm run dev                      # http://localhost:3000
```

### Railway
1. Push repo ke GitHub (privat).
2. Railway → **New Project → Deploy from GitHub repo**, lalu **+ New → Database → PostgreSQL**.
3. Di layanan aplikasi → **Variables**: tambahkan
   - `DATABASE_URL` → *Add Reference* ke `DATABASE_URL` milik layanan Postgres (alamat internal, tanpa TLS),
   - `INITIAL_MASTER_USERNAME` (mis. `Master`) dan `INITIAL_MASTER_PASSWORD` (minimal 10 karakter).
4. Deploy. Saat start, `npm start` menjalankan `scripts/migrate.mjs` (membuat tabel dan akun Master bila belum ada), lalu `next start`.
5. Masuk sebagai Master, lalu **hapus `INITIAL_MASTER_PASSWORD` dari Variables**. Buat akun Admin dan Viewer dari Settings → Pengguna.
6. Settings → Import data: isi data 2026 langsung dari web.

Memakai alamat publik database (bukan internal)? Tambahkan `DATABASE_SSL=true`.

## Keamanan

- Database hanya diakses dari server Next.js (`DATABASE_URL` tidak pernah dikirim ke browser). Browser hanya memegang cookie sesi `httpOnly`, `SameSite=Lax`, `Secure`.
- Kata sandi disimpan sebagai hash bcrypt (pgcrypto). Token sesi acak 256-bit; yang tersimpan di database hanya hash-nya. Sesi 14 hari; berakhir saat logout, saat akun dinonaktifkan, atau saat Master mengganti kata sandi akun itu.
- 8 kali salah dalam 15 menit mengunci username itu selama sisa jendela waktu tersebut.
- Hak akses diperiksa **dua kali**: oleh server (sesi valid, hanya fungsi database dalam daftar putih) dan oleh fungsi database itu sendiri (peran dibaca dari tabel `profiles`). Bug di salah satunya tidak otomatis memberi akses lebih.
- Tidak ada akses langsung ke tabel dari browser, jadi tidak ada RLS. Konsekuensinya: **siapa pun yang memegang `DATABASE_URL` bisa membaca dan mengubah semuanya.** Jangan bagikan; jangan beri awalan `NEXT_PUBLIC_`.
- Log perubahan tidak menyimpan kata sandi maupun hash (hash ada di tabel terpisah, `credentials`).

## 2. Urutan pemakaian pertama

1. Settings → **Import data**: impor 2026 (CSV/XLSX), periksa pratinjau, unduh laporan error, konfirmasi.
2. Settings → **Target tahunan**: periksa kelengkapan baseline, pilih metode alokasi, simpan target.
3. Settings → **Pengguna**: buat akun *Admin* untuk OM (input penjualan) dan *Viewer* untuk Owner/Management. Kata sandi akun mana pun bisa diganti Master dari tombol **Ganti kata sandi** di baris akun itu (minimal 10 karakter; perubahan tercatat di Log perubahan tanpa menyimpan kata sandinya).
4. OM masuk dan mengisi **Input** pukul 13:00, 18:00, 21:00.

## 3. Definisi Net Sales dan pemetaan impor

Net Sales = penjualan setelah diskon sesuai laporan POS Alire. Aplikasi tidak menambah atau
mengurangi pajak maupun service charge. **Tetapkan satu kolom laporan POS, tulis namanya di
Settings → Sistem → Definisi Net Sales, dan pakai kolom itu untuk data 2026 dan input harian.**

| Kolom aplikasi | Header yang dikenali otomatis | Wajib | Keterangan |
|---|---|---|---|
| Tanggal | `date`, `tanggal` | ya | `YYYY-MM-DD`, `DD/MM/YYYY`, atau tanggal Excel |
| Closing | `daily_closing_net_sales`, `net sales`, `closing` | ya* | total akhir hari |
| 13:00 | `13:00`, `cp1` | tidak | kumulatif |
| 18:00 | `18:00`, `cp2` | tidak | kumulatif |
| 21:00 | `21:00`, `cp3` | tidak | kumulatif |

\* Bila kosong, closing tersimpan NULL, kecuali opsi "gunakan 21:00 sebagai closing" dicentang.
Pemetaan bisa diubah di layar impor. Sel kosong, `-`, atau `N/A` = NULL. `0` = benar-benar nol.
Satu titik atau koma yang diikuti tiga angka dibaca sebagai pemisah ribuan. XLSX: hanya sheet pertama.

## 4. Aturan perhitungan

| Hal | Aturan |
|---|---|
| Target tahunan | closing baseline × (1 + pertumbuhan), dibulatkan ke rupiah |
| Target bulanan | proporsional terhadap penjualan bulan di baseline |
| Target harian | proporsional di dalam bulan; selisih pembulatan dibagi dengan *largest remainder*, jadi total selalu pas |
| Metode alokasi | `Tanggal kalender yang sama` (bawaan, sesuai brief) atau `Hari yang sama, tanggal terdekat` |
| Hari baseline kosong | bobot estimasi: hari-sama di bulan itu (≥2 data) → pola hari setahun disesuaikan level bulan → rata-rata tahun. Ditandai, tidak pernah disimpan sebagai aktual |
| Baseline belum lengkap | hari kosong diisi estimasi; wajib dicentang "disetujui manajemen" sebelum disimpan. Bila lengkap, tidak ada yang ditampilkan |
| Pacing 13:00/18:00 | median rasio checkpoint ÷ closing dari baseline; hari kerja/akhir pekan bila sampel ≥20, selain itu semua hari; provisional bila <30 |
| YoY harian | checkpoint yang sama, tanggal kalender yang sama tahun lalu; N/A bila kosong atau nol |
| YoY bulan/tahun | hanya hari yang punya closing di kedua tahun |
| MoM | bulan berjalan: tanggal yang sama bulan lalu (1–14 vs 1–14); bulan selesai: penuh. Tanggal yang kosong di salah satu bulan tidak dihitung |
| Target s.d. tanggal | closing dibanding target hari-hari yang sudah closing (hari kosong tidak dihitung), plus selisih rupiahnya; "target penuh" memakai target seluruh periode |
| Overview | dihitung s.d. tanggal closing terakhir; tabel harian memuat seluruh tanggal bulan itu |
| Catatan harian | opsional, maks. 300 huruf, diisi di Input, tampil di tabel harian dan Tracker; tercatat di log |
| Data tidak lengkap | tanpa closing, atau input manual yang kurang checkpoint (data impor cukup closing). Hari ini dihitung setelah ada isian |
| Perjalanan tahunan | penjumlahan berjalan closing yang tercatat; hari kosong tidak ditambahkan dan jumlahnya disebut di bawah grafik |
| Warna kalender | hijau ≥100%, kuning ≥85% (bisa diubah), merah di bawahnya, abu-abu tanpa closing/target |

Target tidak berubah otomatis ketika data baseline diedit; Settings menampilkan peringatan agar dihitung ulang.

## 5. Hak akses

Semua orang harus masuk dengan username dan kata sandi sebelum melihat data. Akun hanya dibuat oleh Master. Audit log tidak bisa diubah atau dihapus. Tiga peran:

| | Master | Admin | Viewer |
|---|---|---|---|
| Lihat Overview, Tracker, Performance | ya | ya | ya |
| Input, koreksi penjualan, catatan harian | ya | ya | tidak |
| Settings (target, import, checkpoint, pengguna, hak akses, log, sistem) | ya | tidak | tidak |

Menu Settings hanya tampil untuk Master, dan fungsi database menolak penulisan Settings dari peran lain.
Master tidak bisa mencabut aksesnya sendiri. Kata sandi akun mana pun diganti Master dari tombol **Ganti kata sandi** (minimal 10, maksimal 72 karakter).

## 6. Tahun berikutnya

Tidak ada tahun yang dipatok. Untuk 2028: pastikan data 2027 lengkap, ubah *Tahun aktif* di
Settings → Sistem, lalu buat target 2028 dengan baseline 2027. Data lama tetap tersimpan.

## 7. Status verifikasi

| Area | Status |
|---|---|
| Kalkulasi, skema database, peran, login/sesi, handler API | diuji di pengembangan terhadap PostgreSQL 16 (berkas uji tidak disertakan di paket ini) |
| `scripts/migrate.mjs` | berjalan benar dengan penyambung tiruan: migrasi sekali jalan, akun Master dibuat sekali |
| Pemeriksaan tipe | lulus memakai tipe pengganti untuk React/Next/pg (tanpa `noImplicitAny`) |
| `next build`, driver `pg` asli (`src/server/pg-db.ts`, ~30 baris), pembungkus rute Next, Railway | **belum diuji** |

### Checklist sebelum dipakai produksi
- [ ] `npm run build` selesai tanpa error; `npm run typecheck` lulus dengan tipe sungguhan
- [ ] Masuk sebagai Master; `INITIAL_MASTER_PASSWORD` sudah dihapus dari Variables
- [ ] Viewer tidak bisa menginput; Admin tidak melihat menu Settings; akun nonaktif langsung terlempar
- [ ] OM menyimpan 13:00; layar Owner ikut berubah dalam ±15 detik tanpa refresh
- [ ] Buat, ubah, nonaktifkan pengguna, dan ganti kata sandi dari Settings
- [ ] Impor file 2026 asli dan cocokkan total tahunan dengan laporan POS
- [ ] Aktifkan backup Postgres di Railway
- [ ] Coba input di ponsel OM (target < 30 detik)

## 8. Desain

Warna dan huruf diatur satu kali di `src/app/globals.css` (token `@theme`). Komponen bersama ada di
`src/components/ui.tsx` (kartu, judul halaman, tombol, tabel, status). Pakai itu untuk halaman baru.
Huruf disimpan di `src/app/fonts/`: Fraunces (judul) dan Inter (isi, subset Latin), lisensinya di folder yang sama.

## 9. Struktur

```
db/migrations/   skema, fungsi (semua aturan peran), login/sesi
scripts/         migrate.mjs: jalankan migrasi + buat Master pertama
src/lib/         logika murni (target, pacing, metrik, impor) + api-store (klien /api)
src/server/      handlers.ts (seluruh API, tanpa framework) dan pg-db.ts (satu-satunya koneksi database)
src/components/  halaman dan komponen UI
src/app/         rute Next.js; src/app/api/[...path] meneruskan ke handlers
```

Sinkronisasi antar-layar memakai polling ringan (penghitung versi tiap 15 detik saat tab terlihat), bukan Realtime.
Grafik dibuat sebagai komponen SVG kecil (tanpa Recharts) dan komponen UI ditulis langsung
dengan Tailwind (tanpa shadcn/ui).
