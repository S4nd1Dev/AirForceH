/**
 * Modul landmark: deteksi wajah dengan MediaPipe Tasks Vision,
 * lalu ambil posisi ujung hidung sebagai kontrol pesawat.
 * TODO (tahap 3).
 */

/**
 * Menginisialisasi face landmarker.
 * @returns {Promise<void>}
 */
export async function initLandmarker() {
  throw new Error("Belum diimplementasikan (tahap 3).");
}

/**
 * Mengambil posisi hidung ternormalisasi (0..1) dari frame video.
 * @param {HTMLVideoElement} video
 * @param {number} timestampMs
 * @returns {{x:number, y:number} | null}
 */
export function getNosePosition(video, timestampMs) {
  return null;
}
