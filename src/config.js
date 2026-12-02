/**
 * Konfigurasi terpusat. Semua angka "ajaib" ditaruh di sini agar mudah di-tuning.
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
  bullet: { speed: 1.4, radius: 4, color: "#ffe066" }, // speed dalam layar/detik (ternormalisasi)
};