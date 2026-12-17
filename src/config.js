/**
- Konfigurasi terpusat.
- - Zona Biru: diam (< pewMinDb)
- - Zona Kuning: suara manusia biasa (>= pewMinDb) + lafal "piw" -> Tembak
- - Nada Tinggi: suara manusia dengan pitch >= boomMinHz (ditahan sebentar) -> Bom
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
  // Batas tetap Mode Cowo & Cewe (suara ngomong biasa di garis kuning, nada tinggi di garis merah pitch)
  // Ngomong biasa: cowo ~85-155 Hz, cewe ~165-255 Hz. Batas bom diletakkan jauh di atasnya.
  voiceModes: {
    male: {
      label: "Cowo",
      pewMinDb: -44,
      boomMinHz: 220,
      minPitchHz: 75,
      maxPitchHz: 500,
    },
    female: {
      label: "Cewe",
      pewMinDb: -44,
      boomMinHz: 380,
      minPitchHz: 130,
      maxPitchHz: 800,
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
  // Deteksi bom: suara manusia (melewati garis kuning) dengan pitch di atas garis merah pitch
  bombTrigger: {
    minHz: 220, // Garis Merah pitch (otomatis mengikuti voiceModes)
    releaseHz: 20, // pitch harus turun sebesar ini di bawah batas sebelum bom bisa dipicu lagi
    adjustStepHz: 10, // langkah tombol -/+
    confirmFrames: 5, // nada tinggi harus bertahan ~80 ms agar "piw" yang naik sesaat tidak memicu bom
    cooldownMs: 8000,
  },
  // Analisis pitch fundamental suara manusia
  pitch: {
    fftSize: 2048,
    window: 1024,
    minHz: 75,
    maxHz: 500,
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
