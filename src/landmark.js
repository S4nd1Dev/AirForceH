import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { CONFIG } from "./config.js";

/** @type {FaceLandmarker | null} */
let landmarker = null;
let lastVideoTime = -1;
/** @type {{x:number, y:number} | null} hasil frame terakhir (dipakai ulang jika frame video belum berganti) */
let lastNose = null;
/** @type {{x:number, y:number} | null} posisi setelah smoothing */
let smoothed = null;

/**
 * Menginisialisasi face landmarker. Mencoba GPU dulu, jatuh ke CPU jika gagal.
 * @returns {Promise<void>}
 */
export async function initLandmarker() {
  if (landmarker) return; // sudah dimuat (mis. saat mulai ulang setelah Keluar)
  const fileset = await FilesetResolver.forVisionTasks(CONFIG.landmark.wasmPath);
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: CONFIG.landmark.modelPath, delegate },
    runningMode: "VIDEO",
    numFaces: 1,
  });

  try {
    landmarker = await FaceLandmarker.createFromOptions(fileset, options("GPU"));
  } catch {
    landmarker = await FaceLandmarker.createFromOptions(fileset, options("CPU"));
  }
}

/**
 * Memetakan nilai dari rentang [min, max] ke [0, 1] lalu membatasi hasilnya.
 * @param {number} v
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function remap(v, min, max) {
  return Math.min(1, Math.max(0, (v - min) / (max - min)));
}

/**
 * Mengambil posisi hidung ternormalisasi (0..1) dari frame video.
 * Sumbu x dicerminkan agar gerakan terasa seperti bercermin, lalu dihaluskan (EMA).
 * @param {HTMLVideoElement} video
 * @param {number} timestampMs
 * @returns {{x:number, y:number} | null} null jika wajah tidak terdeteksi
 */
export function getNosePosition(video, timestampMs) {
  if (!landmarker || video.readyState < 2) return null;

  // Hindari memproses frame yang sama dua kali (rAF bisa lebih cepat dari kamera).
  if (video.currentTime === lastVideoTime) return lastNose;
  lastVideoTime = video.currentTime;

  const result = landmarker.detectForVideo(video, timestampMs);
  const face = result.faceLandmarks?.[0];
  if (!face) {
    smoothed = null;
    lastNose = null;
    return null;
  }

  const raw = face[CONFIG.landmark.noseIndex];
  const { range, smoothing } = CONFIG.landmark;
  const target = {
    x: remap(1 - raw.x, range.xMin, range.xMax),
    y: remap(raw.y, range.yMin, range.yMax),
  };

  smoothed = smoothed
    ? {
        x: smoothed.x + (target.x - smoothed.x) * smoothing,
        y: smoothed.y + (target.y - smoothed.y) * smoothing,
      }
    : target;

  lastNose = smoothed;
  return lastNose;
}