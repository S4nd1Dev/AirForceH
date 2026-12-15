/**
 * Modul fullscreen: pembungkus Fullscreen API (termasuk awalan webkit untuk Safari).
 * Semua fungsi aman dipanggil di browser yang tidak mendukung (tidak melempar error).
 */

/**
 * @param {HTMLElement} el
 * @returns {boolean} true jika elemen ini bisa dibuat layar penuh
 */
export function isFullscreenSupported(el) {
  return Boolean(el.requestFullscreen || el.webkitRequestFullscreen);
}

/** @returns {boolean} true jika sedang dalam mode layar penuh */
export function isFullscreen() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

/**
 * Masuk layar penuh. Harus dipanggil dari gestur pengguna (klik atau tombol keyboard).
 * @param {HTMLElement} el elemen yang dijadikan layar penuh
 * @returns {Promise<void>}
 */
export async function enterFullscreen(el) {
  if (isFullscreen()) return;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: "hide" });
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
  } catch {
    // Ditolak browser (mis. bukan dari gestur pengguna): permainan tetap jalan di jendela biasa.
  }
}

/**
 * Keluar dari layar penuh.
 * @returns {Promise<void>}
 */
export async function exitFullscreen() {
  try {
    if (document.exitFullscreen) await document.exitFullscreen();
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  } catch {
    // Abaikan.
  }
}

/**
 * Beralih antara layar penuh dan jendela biasa.
 * @param {HTMLElement} el
 * @returns {Promise<void>}
 */
export function toggleFullscreen(el) {
  return isFullscreen() ? exitFullscreen() : enterFullscreen(el);
}

/**
 * Memanggil callback setiap status layar penuh berubah (termasuk saat pemain menekan Esc).
 * @param {() => void} callback
 */
export function onFullscreenChange(callback) {
  document.addEventListener("fullscreenchange", callback);
  document.addEventListener("webkitfullscreenchange", callback);
}