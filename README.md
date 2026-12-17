**Aplikasi: https://nosedive-ace.vercel.app/**

**Video demo: https://youtu.be/IMJ6spXmw2g**

**Laporan: [docs/report.pdf](docs/report.pdf)**

# NoseDive Ace

Game tembak-tembakan pesawat yang dikendalikan **hidung** dan **suara**, langsung di browser.
Pesawat mengikuti posisi hidung dari kamera, ucapkan **"piw!"** untuk menembak, dan tahan
**nada tinggi** (misalnya "iiiii!" melengking) untuk meledakkan bom. Seluruh permainan bisa
direkam menjadi video bersuara.

Tugas Besar Sistem Teknologi Multimedia (IF25-40305), Teknik Informatika ITERA.

![Layar awal NoseDive Ace](docs/img/app-start.png)

## Anggota dan Pembagian Tugas

| Nama | NIM | GitHub | Pembagian tugas |
|---|---|---|---|
| Muhammad Ghama Al Fajri | 123140182 | [@Gahehe52](https://github.com/Gahehe52) | Struktur proyek dan FPS meter, akses kamera + mikrofon (`capture.js`), face landmarker dan pesawat mengikuti hidung (`landmark.js`), musuh, tabrakan, skor, nyawa, jenis musuh dan peluru musuh (`game.js`, `enemies.js`), sprite vektor (`sprites.js`), perekaman video bersuara (`recorder.js`), layar penuh dan tampilan ponsel (`fullscreen.js`), suara efek sintesis (`sfx.js`) |
| Riyan Sandi Prayoga | 123140176 | [@S4nd1Dev](https://github.com/S4nd1Dev) | Deteksi pitch (NSDF) dan mekanik bom, mode suara Cowo/Cewe, deteksi lafal "piw" (kecerahan vokal), sentralisasi konfigurasi (`config.js`), tombol sensitivitas bom |
| Abi Sholihan | 123140192 | [@theTinyKnight](https://github.com/theTinyKnight) | Pemicu tembakan dari lonjakan volume mikrofon (RMS, noise floor adaptif, hysteresis, cooldown), tombol Keluar untuk mematikan kamera dan mikrofon, penyederhanaan syarat aktivasi bom menjadi berbasis nada tinggi, README dan laporan |

## Cara Pakai

1. Buka https://nosedive-ace.vercel.app/ di Chrome, Edge, Firefox, atau Safari (desktop atau ponsel dalam posisi landscape).
2. Pilih **Mode Cowo** (bom ≥ 220 Hz) atau **Mode Cewe** (bom ≥ 380 Hz) sesuai suaramu.
3. Klik **Mulai**, lalu izinkan akses kamera dan mikrofon.
4. Gerakkan kepala untuk menggerakkan pesawat. Posisikan wajah sekitar 30–40 cm dari layar.
5. Ucapkan **"piw"** untuk menembak. Ucapkan berulang ("piw-piw-piw") untuk tembakan beruntun.
6. Tahan **nada tinggi** sampai bar pitch melewati garis merah untuk meledakkan bom (cooldown 8 detik).
7. Klik **● Rekam** untuk mulai merekam dan **■ Berhenti** untuk mengunduh video (`.webm`, atau `.mp4` di Safari).

Kontrol lain di kanan bawah:

| Tombol | Fungsi |
|---|---|
| `-` / `+` | Menggeser batas nada bom ±10 Hz |
| 🎙️ Cowo / Cewe | Mengganti mode suara |
| 🔊 Efek | Mode suara efek: Speaker, Headset, atau Senyap (rekaman tetap bersuara) |
| ⛶ Layar penuh | Beralih layar penuh (atau tekan `F`) |
| Keluar | Mematikan kamera dan mikrofon |

Disarankan memakai **headset** agar suara efek game tidak tertangkap mikrofon.

## Menjalankan Secara Lokal

Prasyarat: [Node.js](https://nodejs.org/) 18 atau lebih baru (sudah diuji dengan Node 22).

```bash
git clone https://github.com/S4nd1Dev/AirForceH.git
cd AirForceH
npm install
npm run dev
```

Buka alamat yang muncul di terminal (biasanya http://localhost:5173). Kamera hanya bisa diakses
lewat `localhost` atau HTTPS. Untuk membuat versi produksi: `npm run build` (hasil di folder `dist/`),
lalu `npm run preview` untuk mencobanya.

## Efek dan Pemicunya

| Efek | Jenis | Pemicu |
|---|---|---|
| Pesawat mengikuti hidung | Visual, landmark wajah | Gerakan kepala (landmark hidung, indeks 1) |
| Tembakan peluru | Visual + suara, berbasis audio | Ucapan "piw" di atas garis kuning (level ≥ −44 dB, pitch suara manusia, vokal /i/) |
| Bom gelombang kejut | Visual + suara, berbasis audio | Nada tinggi ≥ 220 Hz (Cowo) / ≥ 380 Hz (Cewe) yang bertahan 5 frame |
| Meter volume dan pitch | Visual reaktif audio | Level dan nada suara dari mikrofon secara langsung |
| Suara efek | Audio sintesis | Kejadian game: tembak, kena, kombo, bom, game over |
| Rekaman video bersuara | Perekaman | Tombol Rekam / Berhenti |

## Rancangan Pipeline

```
Webcam ──► landmark.js ──► remap 0.3–0.7 + EMA (α = 0.5) ──┐ posisi hidung
          (FaceLandmarker,                                  ▼
           titik hidung)                               game.js ──► Canvas 960×540 ──► recorder.js ──► .webm
                                                        ▲   │       (game + HUD + FPS)   ▲
Mikrofon ──► AnalyserNode ──► audio_fx.js ──────────────┘   │ event                      │ audio campuran
 (tanpa AGC/NS)  (FFT 2048)   level dB, pitch NSDF,          ▼                           │
                              kecerahan vokal          sfx.js (suara efek) ──────────────┘
    └──────────────────────── suara mikrofon ─────────────▲
```

Urutan pemrosesan dalam satu frame `requestAnimationFrame` (`main.js`):

1. **Landmark.** Frame kamera diproses MediaPipe FaceLandmarker (mode `VIDEO`, 1 wajah). Hanya titik
   ujung hidung yang dipakai karena letaknya di tengah wajah dan tetap terdeteksi saat kepala sedikit
   menoleh. Sumbu x dicerminkan agar terasa seperti bercermin. Rentang 0.3–0.7 koordinat kamera
   dipetakan ke seluruh layar supaya pemain cukup menggerakkan kepala sedikit untuk mencapai tepi, lalu
   dihaluskan dengan EMA agar pesawat tidak bergetar. Jika frame kamera belum berganti, hasil
   sebelumnya dipakai ulang supaya inferensi tidak dijalankan dua kali.
2. **Audio.** 2048 sampel mikrofon dari AnalyserNode diubah menjadi tiga fitur: level (dB dari RMS),
   pitch (NSDF / autokorelasi ternormalisasi), dan kecerahan vokal (energi 1500–3400 Hz dibanding
   500–1050 Hz, ciri vokal /i/ pada "piw"). Kami memakai fitur akustik sederhana, bukan pengenalan
   ucapan, agar keputusan bisa diambil setiap frame dengan latensi kecil.
   - **Tembak:** level ≥ garis kuning, pitch suara manusia, dan kecerahan vokal tinggi. Detektor siap
     lagi setelah level turun 4.5 dB, jadi "piw-piw-piw" menghasilkan beberapa peluru.
   - **Bom:** pitch di atas garis merah selama 5 frame berturut-turut, supaya "piw" yang nadanya naik
     sesaat tidak ikut memicu bom.
   - Selama suara efek berbunyi lewat speaker, pemicu suara dijeda sesaat agar suara efek tidak
     tertangkap mikrofon dan memicu tembakan sendiri.
3. **Game.** Posisi hidung, tembak, dan bom menjadi input `updateGame()`. Kejadian game dimasukkan
   ke antrean dan dibunyikan oleh `sfx.js`.
4. **Gambar dan rekam.** Semua digambar ke satu canvas. Video canvas (30 fps) dan audio campuran
   (mikrofon + suara efek) dimasukkan ke **satu** MediaRecorder, sehingga browser yang menyinkronkan
   timestamp gambar dan suara.

## Performa (FPS dan Latensi)

FPS tampil di kiri atas layar. Angka "Deteksi" di sebelahnya adalah lama inferensi landmark wajah per frame.

**Perangkat uji:** laptop AMD Ryzen 5 7537HS, RAM 16 GB, GPU AMD Radeon RX 6550M, Google Chrome 158.0.8127.108 (64-bit).

| Besaran | n | Rata-rata | Min | p5 | Median | p95 | Maks |
|---|---|---|---|---|---|---|---|
| FPS | 113 | **41.5** | 38 | 40 | 41 | 44 | 46 |
| Latensi inferensi (ms) | 113 | **21.8** | 19 | 19.6 | 21.5 | 25 | 29.1 |

- **Cara ukur:** angka FPS dan "Deteksi" di HUD diambil tiap 0.5 detik selama ±60 detik bermain lewat skrip di Console DevTools. Sampel "Deteksi" di bawah 0.5 ms dibuang karena pada frame itu kamera belum memberi gambar baru.
- **Hasil:** target ≥ 15 FPS selalu tercapai (FPS terendah 38). Inferensi (±22 ms dari ±24 ms per frame) menjadi faktor utama yang membatasi FPS.
- **Perkiraan latensi gerakan → pesawat:** ±96 ms (jeda frame kamera ±17 ms + inferensi ±22 ms + smoothing EMA ±33 ms + render ±24 ms). Angka ini perkiraan teoretis, bukan hasil ukur langsung.

### Uji Ketahanan

| Kondisi | Hasil |
|---|---|
| Cahaya redup | Wajah tetap terdeteksi selama ruangan tidak gelap ekstrem |
| Backlight | Wajah tetap terdeteksi selama cahaya di belakang tidak terlalu terang sampai menutupi wajah |
| Jarak 30–40 cm | Aman, wajah terdeteksi dengan baik |
| Jarak ±1 m | Relatif aman, tetapi posisi pesawat kadang melompat karena ada frame yang wajahnya tidak terdeteksi |
| Dua orang di depan kamera | Hanya landmark satu wajah yang diikuti |
| Ruang bising / musik | Cukup aman untuk tembakan biasa, tetapi bergantung pada jenis suara di sekitar |
| "piw" 20 kali | 21 tembakan: semua "piw" terdeteksi, dengan 1 tembakan tambahan |
| Suara efek game | Tidak memicu tembakan sendiri, tetapi audio lain yang diputar laptop (musik, video) dapat memicu tembakan |

## Logbook Mingguan

Logbook lengkap juga tersedia di [docs/logbook.md](docs/logbook.md). Ringkasan per minggu dari riwayat commit:

| Minggu | Tanggal | Anggota | Yang dikerjakan |
|---|---|---|---|
| 1–2 | 2 Des 2026 | Muhammad Ghama Al Fajri | Struktur proyek, loop dasar dengan FPS meter, akses webcam dan mikrofon, pesawat mengikuti hidung |
| 1–2 | 2 Des 2026 | Abi Sholihan | Tembakan dipicu lonjakan volume mikrofon, logbook |
| 1–2 | 3 Des 2026 | Riyan Sandi Prayoga | Deteksi pitch, mekanik bom, konfigurasi pitch, logbook |
| 3 | 10 Des 2026 | Muhammad Ghama Al Fajri | Musuh, tabrakan, skor, nyawa, game over |
| 3 | 10 Des 2026 | Abi Sholihan | Tombol Keluar untuk mematikan kamera dan mikrofon |
| 4 | 15–16 Des 2026 | Muhammad Ghama Al Fajri | Rekaman video bersuara, tampilan 16:9 dan layar penuh, indikator cooldown bom, sprite vektor, tiga jenis musuh baru, kombo, tampilan ponsel, AudioContext untuk iOS |
| 4 | 16 Des 2026 | Riyan Sandi Prayoga | Mode suara Cowo/Cewe, deteksi lafal "piw", penyempurnaan deteksi pitch, sentralisasi `config.js`, tombol sensitivitas bom |
| 4 | 17 Des 2026 | Abi Sholihan | Syarat aktivasi bom diubah menjadi nada tinggi, README, laporan teknis, hasil pengujian FPS, latensi, dan ketahanan |
| 4 | 17 Des 2026 | Muhammad Ghama Al Fajri | Modul suara efek sintesis, peredam pemicu saat efek berbunyi, suara efek masuk ke rekaman |

## Keterbatasan

- Deteksi "piw" memakai fitur akustik, bukan pengenalan ucapan, sehingga vokal /i/ lain (misalnya "hii") juga bisa menembak.
- Batas nada bom bergantung pada suara tiap orang. Karena itu ada dua mode suara dan tombol ±10 Hz.
- Syarat bom dihitung dalam frame (5 frame), jadi bom terasa lebih lambat saat FPS turun.
- Hanya satu wajah yang dilacak saat ada dua orang di depan kamera.
- Pada jarak ±1 m posisi pesawat kadang melompat karena wajah sesekali tidak terdeteksi. Ruangan yang sangat gelap atau backlight yang terlalu terang membuat wajah tidak terdeteksi.
- Audio lain yang diputar laptop (musik, video) dapat memicu tembakan, karena pemicu hanya mengenali ciri suara, bukan sumbernya.
- Saat memakai speaker, pemicu suara dijeda sesaat setiap kali efek berbunyi. Headset memberi pengalaman terbaik.

## Bagian yang Dibantu AI

Dalam pengembangan aplikasi ini, kelompok memanfaatkan kecerdasan buatan (AI) sebagai alat bantu dengan pembagian sebagai berikut:

- **Implementasi kode.** Seluruh kode program dalam repositori ini ditulis dengan bantuan AI. Cakupannya meliputi akses kamera dan mikrofon, deteksi landmark wajah, analisis audio, logika permainan, grafis, suara efek, perekaman video, tampilan antarmuka, dan konfigurasi *deploy*.
- **Dokumentasi.** README ini dan laporan teknis disusun dengan bantuan Claude (Anthropic) berdasarkan kode dan hasil pengujian kelompok, kemudian diperiksa oleh anggota kelompok.

Bagian yang sepenuhnya merupakan hasil pemikiran mahasiswa adalah sebagai berikut:

- **Ide interaksi.** Konsep permainan pesawat yang dikendalikan dengan gerakan hidung, tembakan yang dipicu ucapan "piw", dan bom yang dipicu nada tinggi.
- **Rancangan pipeline.** Penentuan apa yang dideteksi, bagaimana landmark dan sinyal audio diubah menjadi pemicu efek, urutan pemrosesan, serta alasan di balik setiap keputusan tersebut.
- **Pengujian dan evaluasi.** Pelaksanaan pengujian FPS, latensi, dan ketahanan aplikasi.

## Sumber Aset dan Pustaka

| Aset / pustaka | Sumber | Lisensi |
|---|---|---|
| MediaPipe Tasks Vision 0.10.14 (FaceLandmarker, WASM) | [Google AI Edge](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker), dimuat dari jsDelivr | Apache 2.0 |
| Model `face_landmarker.task` (float16) | Google, dimuat dari `storage.googleapis.com` | Apache 2.0 |
| Vite 5 | [vitejs.dev](https://vitejs.dev/) | MIT |
| Gambar pesawat, musuh, latar | Digambar sendiri dengan Canvas 2D (`sprites.js`) | — |
| Suara efek | Disintesis sendiri dengan Web Audio API (`sfx.js`), tanpa berkas audio | — |

Referensi praktikum: Lab 11 Landmark & AR, [informatika-itera/IF25-40305-handson](https://github.com/informatika-itera/IF25-40305-handson).
Algoritma pitch: McLeod & Wyvill, *A Smarter Way to Find Pitch* (ICMC 2005).

## Privasi

Semua pemrosesan kamera dan mikrofon berjalan **di browser pengguna**. Tidak ada frame video atau
suara yang dikirim ke server. Yang diunduh dari internet hanya kode aplikasi dan model MediaPipe.
Rekaman video dibuat di perangkat dan langsung diunduh oleh pemain; aplikasi tidak pernah mengunggahnya.
