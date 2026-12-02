import { CONFIG } from "./config.js";

/**
 * Modul audio: pemicu tembakan berdasarkan lonjakan volume mikrofon.
 *
 * Cara kerja (Web Audio API / AnalyserNode):
 * 1. Ambil sampel waveform tiap frame, hitung RMS lalu ubah ke dBFS.
 * 2. Lacak "noise floor" (kebisingan latar) dengan EMA, tetapi hanya saat suasana tenang,
 *    sehingga suara tembakan tidak ikut menaikkan noise floor.
 * 3. Tembakan dipicu saat level naik melewati (noise floor + margin) DAN di atas batas minimum
 *    absolut. Pemicu hanya terjadi pada tepi naik (onset), lalu harus turun di bawah ambang
 *    release (hysteresis) sebelum bisa memicu lagi, ditambah cooldown agar satu "pew"
 *    tidak menghasilkan banyak tembakan.
 *
 * Deteksi "duar" (bom) dengan analisis nada menyusul di tahap berikutnya.
 */

/**
 * Mengubah amplitudo RMS (0..1) ke desibel full scale.
 * @param {number} rms
 * @returns {number} dBFS, dibatasi minimum -100
 */
function toDb(rms) {
  return rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100;
}

/**
 * Memulai analisis audio dari stream mikrofon.
 * Harus dipanggil setelah gestur pengguna (AudioContext butuh interaksi untuk aktif).
 * @param {MediaStream} stream stream yang berisi track audio
 * @param {{onPew?: Function}} handlers callback saat tembakan terdeteksi
 * @returns {{update: (now:number) => {level:number, floor:number, threshold:number, fired:boolean}, stop: () => void}}
 */
export function startAudioTriggers(stream, handlers = {}) {
  if (stream.getAudioTracks().length === 0) {
    throw new Error("Stream tidak memiliki track mikrofon.");
  }

  const cfg = CONFIG.shoot;
  const audioCtx = new AudioContext();
  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = cfg.fftSize;
  analyser.smoothingTimeConstant = 0;
  source.connect(analyser); // tidak disambung ke destination agar tidak terjadi feedback
  if (audioCtx.state === "suspended") audioCtx.resume();

  const buffer = new Float32Array(analyser.fftSize);
  let floor = cfg.initialFloorDb;
  let armed = true;
  let lastFire = -Infinity;

  /**
   * Analisis satu frame. Panggil dari game loop.
   * @param {number} now timestamp ms (performance.now / rAF)
   */
  function update(now) {
    analyser.getFloatTimeDomainData(buffer);
    let sum = 0;
    for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
    const level = toDb(Math.sqrt(sum / buffer.length));

    const threshold = Math.max(floor + cfg.marginDb, cfg.minDb);
    const release = threshold - cfg.releaseDb;

    // Perbarui noise floor hanya saat tidak ada suara keras.
    if (level < release) {
      floor += (level - floor) * cfg.floorAdapt;
      armed = true;
    }

    let fired = false;
    if (armed && level >= threshold && now - lastFire >= cfg.cooldownMs) {
      armed = false;
      lastFire = now;
      fired = true;
      handlers.onPew?.(level);
    }

    return { level, floor, threshold, fired };
  }

  function stop() {
    source.disconnect();
    audioCtx.close();
  }

  return { update, stop };
}
