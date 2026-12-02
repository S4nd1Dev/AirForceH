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
};