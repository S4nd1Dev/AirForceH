/**
- Konfigurasi terpusat. Semua angka "ajaib" ditaruh di sini agar mudah di-tuning.
 */
export const CONFIG = {
  canvas: { width: 960, height: 540 },
  camera: { width: 640, height: 480, facingMode: "user" },
  // Audio mentah tanpa pemrosesan browser agar lonjakan "piw" dan teriakan "BOOM" tidak terkompresi.
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  target: { fps: 15 },
  landmark: {
    wasmPath: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm",
    modelPath:
      "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
    noseIndex: 1,
    smoothing: 0.5,
    range: { xMin: 0.3, xMax: 0.7, yMin: 0.3, yMax: 0.7 },
  },
  // Deteksi tembakan ("piw"): responsif untuk suara pelan & bisa beruntun cepat.
  shoot: {
    fftSize: 1024,
    initialFloorDb: -60,
    floorAdaptDown: 0.25,
    floorAdaptUp: 0.015,
    marginDb: 10, // cukup +10 dB di atas suara ruangan untuk menembak
    minDb: -50, // batas minimum absolut
    peakDropDb: 4.5, // turun 4.5 dB di sela kata "piw - piw" langsung siap tembak lagi
    cooldownMs: 95,
  },
  // Preset batas bom berdasarkan karakter suara (volume keras + dominan frekuensi rendah/berat).
  voiceModes: {
    male: { label: "Cowo", bombMarginDb: 30, bombMinDb: -15, minBassRatio: 0.62, highHz: 260 },
    female: { label: "Cewe", bombMarginDb: 32, bombMinDb: -13, minBassRatio: 0.52, highHz: 360 },
  },
  defaultVoiceMode: "male",
  // Deteksi bom: harus KERAS sekaligus BERAT/NGE-BASS ("BOOM!" / "DUARR!"), sehingga "piww" tajam tidak akan memicu bom.
  bombTrigger: {
    marginDb: 30, // lonjakan keras di atas noise ruangan (mengikuti voiceModes)
    minDb: -15, // batas minimum teriakan bom (mengikuti voiceModes)
    minBassRatio: 0.62, // porsi energi frekuensi rendah (100-900 Hz) dibanding tinggi (1500-4500 Hz)
    releaseDb: 6,
    confirmFrames: 6, // harus ditahan ~100 ms agar letupan singkat tidak memicu bom
    cooldownMs: 8000,
  },
  // Pembacaan frekuensi fundamental di HUD.
  pitch: {
    fftSize: 2048,
    window: 1024,
    minHz: 80,
    maxHz: 1200,
    highHz: 260,
    minClarity: 0.72,
    voicedMarginDb: 8,
    minDb: -50,
    cooldownMs: 8000,
  },
  bomb: { duration: 0.7, maxRadius: 0.55, color: "#ff9d2e" },
  bullet: { speed: 1.4, radius: 4, color: "#ffe066" },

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
  record: {
    fps: 30,
    videoBitsPerSecond: 4_000_000,
  },
};
