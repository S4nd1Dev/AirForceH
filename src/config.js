/**
- Konfigurasi terpusat.
- - Zona Biru: diam (< pewMinDb)
- - Zona Kuning: suara manusia biasa (>= pewMinDb) + lafal "piw" -> Tembak
- - Zona Merah: suara keras (>= boomMinDb) + lafal "boom" -> Bom
 */
export const CONFIG = {
  canvas: { width: 960, height: 540 },
  camera: { width: 640, height: 480, facingMode: "user" },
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
  // Batas tetap Mode Cowo & Cewe (suara ngomong biasa di garis kuning, teriak "boom" di garis merah)
  voiceModes: {
    male: {
      label: "Cowo",
      pewMinDb: -44,
      boomMinDb: -25,
      minPitchHz: 75,
      maxPitchHz: 270,
      boomBassRatio: 0.72,
    },
    female: {
      label: "Cewe",
      pewMinDb: -44,
      boomMinDb: -22,
      minPitchHz: 130,
      maxPitchHz: 430,
      boomBassRatio: 0.68,
    },
  },
  defaultVoiceMode: "male",
  // Deteksi tembakan ("piw"): suara ngomong biasa melewati garis kuning + lafal "piw"
  shoot: {
    fftSize: 2048,
    minDb: -44, // Garis Kuning (batas mulai zona suara manusia biasa)
    minPiwBrightnessDb: -15, // ciri vokal "i" pada "piw" (energi 1500-3400 Hz vs 500-1050 Hz)
    peakDropDb: 4.5, // penurunan volume di sela ucapan "piw - piw" untuk menembak berikutnya
    cooldownMs: 110,
  },
  // Deteksi bom ("boom"): suara lebih keras (melewati garis merah) + lafal "boom" (/u/ + /m/)
  bombTrigger: {
    minDb: -25, // Garis Merah (otomatis mengikuti voiceModes)
    releaseDb: 6,
    minBassRatio: 0.72, // dominasi frekuensi rendah/bulat "boom" (80-650 Hz)
    maxBrightnessDb: -12, // memastikan bukan suara tajam seperti "piww" atau teriakan "aaah"
    confirmFrames: 3, // bertahan ~50 ms agar ucapan "boom" terbaca mantap
    cooldownMs: 8000,
  },
  // Analisis pitch fundamental suara manusia
  pitch: {
    fftSize: 2048,
    window: 1024,
    minHz: 75,
    maxHz: 430,
    minClarity: 0.45,
  },
  bomb: { duration: 0.7, maxRadius: 0.55, color: "#ff3b3b" },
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
