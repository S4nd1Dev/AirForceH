/**
 * Modul audio: pemicu tembakan ("pew") dan bom/ultimate ("duar").
 * Rencana (sesuai catatan dosen): deteksi lonjakan volume + nada (Web Audio API / AnalyserNode)
 * sebagai pemicu utama, karena speech recognition sering gagal pada kata pendek.
 * TODO (tahap 4).
 */

/**
 * Memulai analisis audio dari stream mikrofon.
 * @param {MediaStream} stream
 * @param {{onPew:Function, onDuar:Function}} handlers
 */
export function startAudioTriggers(stream, handlers) {
  throw new Error("Belum diimplementasikan (tahap 4).");
}
