/**
- Konfigurasi terpusat. Semua angka "ajaib" ditaruh di sini agar mudah di-tuning.
 */
export const CONFIG = {
  canvas: { width: 960, height: 540 },
  camera: { width: 640, height: 480, facingMode: "user" },
  // Audio mentah tanpa pemrosesan browser agar lonjakan "pew" maupun teriakan "BOOM" tidak terkompresi.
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
  // Deteksi tembakan: dibikin SANGAT RENDAH agar suara pelan / nada berat cowo langsung nembak.
  shoot: {
    fftSize: 1024,
    initialFloorDb: -68,
    floorAdapt: 0.04,
    marginDb: 7, // cukup 7 dB di atas noise ruangan untuk menembak
    minDb: -55, // batas minimum sangat rendah (suara pelan/gumam langsung kebaca)
    peakDropDb: 5, // turun 5 dB dari puncak "pew" langsung siap tembak lagi
    cooldownMs: 110,
  },
  // Preset batas teriak bom berdasarkan karakter suara.
  voiceModes: {
    male: { label: "Cowo", bombMarginDb: 20, bombMinDb: -28, highHz: 260 },
    female: { label: "Cewe", bombMarginDb: 24, bombMinDb: -24, highHz: 360 },
  },
  defaultVoiceMode: "male",
  // Deteksi bom: dipicu dari SUARA KERAS / TERIAKAN ("BOOM!" / "DUARR!").
  bombTrigger: {
    marginDb: 20, // lonjakan dB keras di atas noise floor (otomatis mengikuti voiceModes)
    minDb: -28, // batas minimum volume teriakan bom (otomatis mengikuti voiceModes)
    releaseDb: 8, // hysteresis setelah teriak bom
    confirmFrames: 2, // bertahan ~35 ms agar ketukan meja/klik mouse tidak memicu bom
    cooldownMs: 8000,
  },
  // Tetap dipertahankan untuk pembacaan frekuensi di HUD.
  pitch: {
    fftSize: 2048,
    window: 1024,
    minHz: 80,
    maxHz: 1200,
    highHz: 260,
    minClarity: 0.72,
    voicedMarginDb: 8,
    minDb: -52,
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
