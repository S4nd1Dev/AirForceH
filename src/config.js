/**
- Konfigurasi terpusat. Semua angka "ajaib" ditaruh di sini agar mudah di-tuning.
 */
export const CONFIG = {
  canvas: { width: 960, height: 540 },
  camera: { width: 640, height: 480, facingMode: "user" },
  // Audio mentah (tanpa pemrosesan browser) agar lonjakan volume "pew"/"duar" tidak diredam.
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  target: { fps: 15 },
  landmark: {
    // Versi WASM harus sama dengan versi @mediapipe/tasks-vision di package.json.
    wasmPath: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm",
    modelPath:
      "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
    noseIndex: 1, // indeks landmark ujung hidung pada face mesh MediaPipe
    smoothing: 0.5, // alpha EMA: 0 = sangat halus tapi lambat, 1 = tanpa smoothing
    // Area gerak hidung (koordinat kamera ternormalisasi) yang dipetakan ke seluruh layar.
    // Dipersempit supaya pemain tidak perlu menggeser kepala sampai ke tepi frame kamera.
    range: { xMin: 0.3, xMax: 0.7, yMin: 0.3, yMax: 0.7 },
  },
  // Deteksi tembakan dari lonjakan volume mikrofon (lihat audio_fx.js).
  shoot: {
    fftSize: 1024, // jumlah sampel per analisis (~21 ms pada 48 kHz)
    initialFloorDb: -60, // perkiraan awal kebisingan latar
    floorAdapt: 0.02, // kecepatan adaptasi noise floor (EMA) saat suasana tenang
    marginDb: 18, // seberapa keras di atas noise floor agar dianggap tembakan
    minDb: -38, // batas minimum absolut, mencegah tembakan di ruangan yang sangat sunyi
    releaseDb: 6, // hysteresis: level harus turun sejauh ini di bawah ambang sebelum bisa menembak lagi
    cooldownMs: 150, // jeda minimum antar tembakan
  },
  // Preset batas frekuensi bom berdasarkan karakter suara.
  voiceModes: {
    male: { label: "Cowo", highHz: 210 },
    female: { label: "Cewe", highHz: 330 },
  },
  defaultVoiceMode: "male",
  // Deteksi bom dari nada tinggi (lihat audio_fx.js). Autokorelasi pada waveform.
  pitch: {
    fftSize: 2048, // jendela analisis nada (~43 ms pada 48 kHz)
    window: 1024, // jumlah sampel yang dipakai untuk autokorelasi
    minHz: 80, // batas bawah pencarian nada
    maxHz: 1200, // batas atas pencarian nada
    highHz: 210, // otomatis mengikuti preset voiceModes saat mode dipilih
    rearmRatio: 0.85, // nada harus turun di bawah highHz * rasio ini sebelum bisa memicu lagi
    minClarity: 0.65, // diturunkan dari 0.8 agar vokal "duarr"/"iiih" yang agak serak tetap terbaca
    voicedMarginDb: 8, // level harus segini di atas noise floor agar dianggap bersuara
    minDb: -45, // batas minimum absolut level suara untuk analisis nada
    confirmFrames: 2, // cukup 2 frame berturut-turut agar teriakan singkat langsung meledak
    cooldownMs: 8000, // jeda minimum antar bom (bom membersihkan layar, jadi harus terasa langka)
  },
  bomb: { duration: 0.7, maxRadius: 0.55, color: "#ff9d2e" }, // duration detik; maxRadius relatif lebar layar
  bullet: { speed: 1.4, radius: 4, color: "#ffe066" }, // speed dalam layar/detik (ternormalisasi)

  // Musuh: parameter kemunculan dan kecepatan umum. Definisi tiap jenis musuh ada di enemies.js.
  // Semua jarak/kecepatan dalam satuan tinggi layar (ternormalisasi), kecepatan per detik.
  enemy: {
    firstSpawnDelay: 1.0, // jeda sebelum musuh pertama (detik)
    startInterval: 1.4, // jarak antar kemunculan di awal permainan (detik)
    minInterval: 0.6, // jarak antar kemunculan paling cepat (saat kesulitan maksimum)
    rampSeconds: 90, // waktu sampai kesulitan mencapai maksimum
    speedStart: 0.14, // kecepatan turun di awal
    speedEnd: 0.28, // kecepatan turun saat kesulitan maksimum
    swayAmp: 0.04, // simpangan goyang kiri-kanan (relatif lebar layar)
    swayFreq: 1.6, // kecepatan goyangan (rad/detik)
  },
  // Skor: kombo naik tiap musuh dikalahkan; musuh yang lolos memotong skor dan mereset kombo.
  scoring: {
    comboStep: 5, // setiap sekian kill berturut-turut, pengali naik 1
    comboMaxMult: 4, // pengali skor maksimum
    escapePenaltyRatio: 0.5, // skor yang dipotong = poin musuh x rasio ini (tidak sampai di bawah 0)
  },
  player: {
    lives: 5,
    hitRadius: 0.03, // radius tabrakan pesawat (satuan tinggi layar), sengaja lebih kecil dari gambarnya
    invulnerableSec: 1.5, // kedap setelah terkena musuh
    restartDelaySec: 1.2, // jeda sebelum game over bisa di-restart dengan suara
  },
  // Perekaman video bersuara (lihat recorder.js).
  record: {
    fps: 30, // frame rate rekaman dari canvas
    videoBitsPerSecond: 4_000_000, // ~4 Mbps, cukup tajam untuk 960x540
  },
};
