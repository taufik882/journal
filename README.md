# Jurnal Trading

Aplikasi web jurnal trading multi-instrumen pribadi untuk mencatat, mengevaluasi performa terealisasi, dan memantau distribusi kas lintas broker pada instrumen **Saham BEI**, **Kripto (Spot & Futures)**, dan **Forex**. Dibangun dengan arsitektur serverless ringan menggunakan Vue 3 di sisi klien, Google Apps Script sebagai API eksternal, dan Google Sheets sebagai penyimpanan data (zona waktu `Asia/Jakarta`).

## Fitur Utama

- **Saham BEI (`/saham/dashboard`, `/saham/input`):** Khusus posisi `Long` (1 lot = 100 lembar) dengan validasi 5 tingkat fraksi harga reguler BEI, opsi `papan_pemantauan_khusus` (FCA fraksi Rp1 untuk harga di atas Rp199), pemisahan komisi broker (`fee_min`) dan pajak jual, serta dukungan override fee manual.
- **Kripto (`/kripto/dashboard`, `/kripto/input`):**
  - **Spot** (`IDR` dan `USD`/`USDT`, khusus `Long`, leverage `1`) dengan model inklusif Net-from-Modal serta dukungan override fee dan `jumlah_koin`.
  - **Futures** (`USD`/`USDT`, `Long`/`Short`) berbasis margin dan leverage, opsi `mode_margin` (`Isolated`/`Cross`), `harga_likuidasi`, `funding_fee`, serta kalkulasi `roe_persen`.
- **Forex (`/forex/dashboard`, `/forex/input`):** Akun berbasis `USD` (`Long`/`Short`) dengan `contract_size` otomatis per pair (`XAU` 100, `XAG` 5000, lainnya 100000), opsi override `contract_size`, `kurs_konversi_usd`, dan `pip_value`, komisi round-turn di `fee_entry` (`fee_exit = 0`) dengan dukungan `fee_entry_override`, serta `swap` dan `modal_margin` opsional.
- **Manajemen Modal Broker (`/modal`):** Pencatatan mutasi `Saldo_Awal`, `Deposit`, dan `Withdraw` (dengan `biaya_admin` khusus `Deposit` dan `Withdraw`), menampilkan indikator **Saldo Terealisasi**, **Modal Terikat di Posisi Open**, dan **Kas Tersedia** per kelompok `(nama_broker, instrumen, mata_uang)`.
- **Mode Edit & Tutup Posisi:** Mendukung pengeditan transaksi `Open` maupun `Closed` serta penutupan posisi melalui parameter query (`?edit=<id>&aksi=tutup`), dengan presisi aritmetika menggunakan `decimal.js`.
- **Autentikasi & Keamanan Transport:** Gerbang login (`/login`) dengan token sesi di `sessionStorage`, komunikasi `POST` (`Content-Type: text/plain;charset=utf-8`) ke Google Apps Script untuk menghindari CORS preflight, penanganan sesi 401 reaktif, validasi `redirect` pasca-login anti open-redirect, serta rute fallback.
- **Tanpa Harga Live:** Posisi `Open` Kripto dan Forex tidak menarik harga live maupun floating PnL; performa dihitung dari transaksi berstatus `Closed`.

## Tech Stack

- **Frontend:** Vue 3 (`^3.5.41`), Vite (`^8.2.2`), Tailwind CSS (`@tailwindcss/vite` `^4.3.3`)
- **State & Routing:** Pinia (`^4.0.3`), Vue Router (`^4.6.4`)
- **Kalkulasi Finansial:** `decimal.js` (`^10.6.0`)
- **Pengujian:** Vitest (`^5.1.2`, environment `node`)
- **Backend & Database:** Google Apps Script (`code.gs`, eksternal di luar repo) dan Google Sheets
- **Hosting:** Vercel (`vercel.json` untuk rewrite SPA)

## Skema Google Sheets (5 Tab)

Konfigurasi tarif broker atau exchange dikelola langsung pada tab `Konfigurasi_Fee` (tidak ada halaman pengaturan fee di antarmuka web).

| Nama Tab | Jumlah Kolom | Fungsi |
| :--- | :---: | :--- |
| `Konfigurasi_Fee` | 12 | Tarif fee broker/exchange (`persen`, `per_lot`, `flat`), `fee_min`, pajak jual, dan status `aktif` (`TRUE`/`FALSE`) |
| `Modal_Broker` | 10 | Riwayat mutasi `Saldo_Awal`, `Deposit`, `Withdraw`, dan `biaya_admin` |
| `Transaksi_Saham` | 24 | Jurnal posisi saham BEI beserta snapshot rate dan hasil kalkulasi |
| `Transaksi_Kripto` | 29 | Jurnal posisi Spot & Futures kripto beserta `funding_fee` dan `roe_persen` |
| `Transaksi_Forex` | 26 | Jurnal posisi Forex beserta `contract_size`, `swap`, `pip_value`, dan kurs konversi |

Catatan format `Konfigurasi_Fee`: tulis nilai rate persen sebagai angka murni (misal `0.15` untuk 0,15%), gunakan `mata_uang` bernilai `IDR` atau `USD` (`USDT` otomatis dilebur ke `USD`), dan hindari simbol mata uang maupun spasi tambahan di awal atau akhir sel.

## Struktur Proyek

```text
.
├── public/
│   └── favicon.svg
├── src/
│   ├── assets/styles/main.css
│   ├── components/
│   │   ├── common/          # FieldLabel, LoginGate, NavBar
│   │   ├── forex/           # ForexDashboard, ForexForm
│   │   ├── kripto/          # KriptoDashboard, KriptoForm
│   │   ├── modal/           # ModalBrokerPage
│   │   └── saham/           # SahamDashboard, SahamForm
│   ├── router/index.js
│   ├── services/apiService.js
│   ├── stores/              # auth, configFee, forex, kripto, modalBroker, saham
│   ├── utils/               # dateHelper, decimalHelper, tradeCalculators
│   ├── views/               # Pembungkus halaman per rute
│   ├── App.vue
│   └── main.js
├── tests/
│   ├── services/            # Uji transport API dan penanganan 401
│   ├── stores/              # Uji store konfigurasi, modal, saham, kripto, forex
│   └── utils/               # Uji kalkulator transaksi, pembulatan, dan tanggal
├── .env.example
├── index.html
├── package.json
├── vercel.json
└── vite.config.js
```

## Menjalankan Secara Lokal

1. Pasang dependensi:
   ```bash
   npm install
   ```
2. Salin `.env.example` menjadi `.env` (atau `.env.local`), lalu atur URL Web App Google Apps Script Anda:
   ```env
   VITE_APPS_SCRIPT_URL=[https://script.google.com/macros/s/](https://script.google.com/macros/s/)<DEPLOYMENT_ID>/exec
   ```
   Protokol `http://` hanya diizinkan pada `localhost` atau `127.0.0.1` untuk pengujian lokal.
3. Jalankan server pengembangan:
   ```bash
   npm run dev
   ```
4. Jalankan pengujian unit dan build produksi:
   ```bash
   npm test
   npm run test:watch   # mode pantau (opsional)
   npm run build
   ```