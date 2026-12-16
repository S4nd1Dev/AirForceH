/**
- Konfigurasi terpusat. Batas deteksi suara dibuat TETAP (statis) agar konsisten.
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
  // Batas suara tetap (tidak berubah-ubah otomatis)
  voiceModes: {
    male: { label: "Cowo", pewMinHz: 95, boomMinHz: 165 },
    female: { label: "Cewe", pewMinHz: 150, boomMinHz: 260 },
  },
  defaultVoiceMode: "male",
  // Deteksi tembakan ("piw"): nada rendah mulai dari pewMinHz (95 Hz untuk cowo)
  shoot: {
    fftSize: 1024,
    minDb: -48, // batas volume minimum tetap agar suara pelan/rendah terbaca
    pewMinHz: 95, // batas bawah nada tembak (tetap)
    peakDropDb: 4, // turun 4 dB di sela ucapan "piw - piw" langsung siap tembak lagi
    cooldownMs: 100,
  },
  // Deteksi bom ("BOOM"): nada tinggi di atas boomMinHz (100+ Hz untuk cowo)
  pitch: {
    fftSize: 2048,
    window: 1024,
    minHz: 75, // batas bawah pencarian pitch (di bawah 95 Hz agar 95 Hz terbaca akurat)
    maxHz: 1000,
    highHz: 165, // batas nada tinggi bom (tetap, mengikuti voiceModes)
    minClarity: 0.62, // cukup responsif untuk ucapan singkat "piw" maupun "boom"
    minDb: -48, // batas volume minimum tetap
    confirmFrames: 2, // butuh 2 frame berturut-turut di nada tinggi agar tidak bocor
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
