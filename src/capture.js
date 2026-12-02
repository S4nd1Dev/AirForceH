import { CONFIG } from "./config.js";

/**
 * Menerjemahkan error getUserMedia menjadi pesan yang ramah untuk pengguna.
 * @param {DOMException} err
 * @returns {string}
 */
function describeMediaError(err) {
  switch (err?.name) {
    case "NotAllowedError":
      return "Izin kamera/mikrofon ditolak. Izinkan lewat ikon gembok di address bar, lalu muat ulang.";
    case "NotFoundError":
      return "Kamera atau mikrofon tidak ditemukan di perangkat ini.";
    case "NotReadableError":
      return "Kamera/mikrofon sedang dipakai aplikasi lain.";
    default:
      return `Gagal membuka kamera/mikrofon (${err?.name ?? "unknown"}).`;
  }
}

/**
 * Meminta izin dan membuka stream kamera + mikrofon, lalu memasangnya ke elemen video.
 * Harus dipanggil dari gestur pengguna (klik) dan berjalan di HTTPS atau localhost.
 * @param {HTMLVideoElement} video elemen video tujuan
 * @returns {Promise<MediaStream>} stream yang berisi track video dan audio
 * @throws {Error} dengan pesan berbahasa Indonesia jika gagal
 */
export async function openMedia(video) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Browser ini tidak mendukung akses kamera. Gunakan HTTPS atau localhost.");
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: CONFIG.camera.width },
        height: { ideal: CONFIG.camera.height },
        facingMode: CONFIG.camera.facingMode,
      },
      audio: CONFIG.audio,
    });
  } catch (err) {
    throw new Error(describeMediaError(err));
  }

  video.srcObject = stream;
  await video.play();
  return stream;
}