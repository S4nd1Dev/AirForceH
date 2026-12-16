/**
- Konfigurasi terpusat. Semua angka "ajaib" ditaruh di sini agar mudah di-tuning.
 */
export const CONFIG = {
  canvas: { width: 960, height: 540 },
  camera: { width: 640, height: 480, facingMode: "user" },
  // Audio mentah tanpa pemrosesan browser agar lonjakan "piw" berkali-kali tidak terkompresi.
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
    range: { xMin: 0.3, xMax: 0.7, yMin: 0.3, yMax: 0.7 },
  },
  // Deteksi tembakan dari lonjakan volume mikrofon (lihat audio_fx.js).
  shoot: {
    fftSize: 1024, // jumlah sampel per analisis (~21 ms pada 48 kHz)
    initialFloorDb: -65, // perkiraan awal kebisingan latar
    floorAdapt: 0.04, // kecepatan adaptasi noise floor saat suasana tenang
    marginDb: 12, // lonjakan di atas noise floor untuk menembak
    minDb: -50, // batas minimum absolut agar suara normal jarak 30-40 cm tetap peka
    peakDropDb: 6, // volume cukup turun 6 dB dari puncak "piw" sebelumnya untuk siap tembak lagi
    cooldownMs: 110, // jeda minimum antar tembakan cepat
  },
  // Preset batas frekuensi bom berdasarkan karakter suara (harus di atas nada bicara "piw").
  voiceModes: {
    male: { label: "Cowo", highHz: 290 },
    female: { label: "Cewe", highHz: 420 },
  },
  defaultVoiceMode: "male",
  // Deteksi bom dari nada tinggi yang DITAHAN (lihat audio_fx.js).
  pitch: {
    fftSize: 2048, // jendela analisis nada (~43 ms pada 48 kHz)
    window: 1024, // jumlah sampel yang dipakai untuk autokorelasi
    minHz: 80, // batas bawah pencarian nada
    maxHz: 1200, // batas atas pencarian nada
    highHz: 290, // otomatis mengikuti preset voiceModes saat mode dipilih
    rearmRatio: 0.85, // nada harus turun di bawah highHz * rasio ini sebelum bisa memicu lagi
    minClarity: 0.72, // kejernihan nada agar bunyi letupan "piw" tidak salah dibaca sebagai nada tinggi
    voicedMarginDb: 8, // level harus segini di atas noise floor agar dianggap bersuara
    minDb: -50, // batas minimum absolut level suara untuk analisis nada
    confirmFrames: 8, // nada tinggi harus DITAHAN ~8 frame (~140 ms) agar "piw" pendek tidak memicu bom
    cooldownMs: 8000, // jeda minimum antar bom
  },
  bomb: { duration: 0.7, maxRadius: 0.55, color: "#ff9d2e" },
  bullet: { speed: 1.4, radius: 4, color: "#ffe066" },

  // Musuh: parameter kemunculan dan kecepatan umum.
  enemy: {
    firstSpawnDelay: 1.0,
    startInterval: 1.4,
    minInterval: 0.6,
    rampSeconds: 90,
    speedStart: 0.14,
    speedEnd: 0.28,
    swayAmp: 0.04,
    swayFreq: 1.6,
  },
  // Skor
  scoring: {
    comboStep: 5,
    comboMaxMult: 4,
    escapePenaltyRatio: 0.5,
  },
  player: {
    lives: 5,
    hitRadius: 0.03,
    invulnerableSec: 1.5,
    restartDelaySec: 1.2,
  },
  // Perekaman video bersuara
  record: {
    fps: 30,
    videoBitsPerSecond: 4_000_000,
  },
};
