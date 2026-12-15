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
 * Bom ("duar") dipicu oleh NADA TINGGI yang ditahan, bukan kata "duar":
 * 1. Analyser kedua (fftSize lebih besar) menghitung frekuensi dasar lewat autokorelasi ternormalisasi.
 * 2. Nada hanya dihitung saat suara cukup keras (voiced) dan autokorelasinya jernih.
 * 3. Bom terpicu bila nada >= highHz bertahan confirmFrames frame berturut-turut, lalu
 *    nada harus turun dulu (hysteresis) dan ada cooldown sebelum bisa memicu lagi.
 *    Sisa cooldown dikirim ke luar lewat update() agar bisa ditampilkan di layar.
 */

/**
 * Memperkirakan frekuensi dasar (Hz) dengan autokorelasi ternormalisasi (NSDF).
 * Memilih puncak pertama yang mendekati puncak tertinggi untuk menghindari kesalahan oktaf.
 * @param {Float32Array} buf waveform time-domain
 * @param {number} sampleRate
 * @param {{window:number, minHz:number, maxHz:number}} cfg
 * @returns {{hz:number, clarity:number}} hz = 0 jika tidak ada nada
 */
export function detectPitch(buf, sampleRate, cfg) {
  const minLag = Math.max(2, Math.floor(sampleRate / cfg.maxHz));
  const maxLag = Math.min(buf.length - cfg.window - 1, Math.ceil(sampleRate / cfg.minHz));
  const n = cfg.window;
  if (maxLag <= minLag) return { hz: 0, clarity: 0 };

  const nsdf = new Float32Array(maxLag + 2);
  let best = 0;
  for (let lag = minLag; lag <= maxLag + 1 && lag + n <= buf.length; lag++) {
    let acf = 0;
    let m = 0;
    for (let i = 0; i < n; i++) {
      const a = buf[i];
      const b = buf[i + lag];
      acf += a * b;
      m += a * a + b * b;
    }
    const v = m > 0 ? (2 * acf) / m : 0;
    nsdf[lag] = v;
    if (v > best) best = v;
  }
  if (best <= 0) return { hz: 0, clarity: 0 };

  // Puncak lokal pertama yang >= 0.9 * puncak tertinggi.
  for (let lag = minLag + 1; lag <= maxLag; lag++) {
    const v = nsdf[lag];
    if (v >= 0.9 * best && v >= nsdf[lag - 1] && v >= nsdf[lag + 1]) {
      // Interpolasi parabola untuk presisi sub-sampel.
      const a = nsdf[lag - 1];
      const c = nsdf[lag + 1];
      const denom = a - 2 * v + c;
      const shift = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
      return { hz: sampleRate / (lag + shift), clarity: v };
    }
  }
  return { hz: 0, clarity: 0 };
}

/**
 * Mengubah amplitudo RMS (0..1) ke desibel full scale.
 * @param {number} rms
 * @returns {number} dBFS, dibatasi minimum -100
 */
function toDb(rms) {
  return rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100;
}

/**
 * Membuat AudioContext dan langsung meng-aktifkannya (resume).
 * Di iOS Safari, ini HARUS dipanggil secara sinkron di dalam handler klik/sentuh
 * (sebelum await apa pun), kalau tidak konteks tetap "suspended" dan audio tidak pernah berjalan.
 * @returns {AudioContext}
 */
export function createAudioContext() {
  const Ctor = window.AudioContext ?? window.webkitAudioContext;
  const ctx = new Ctor();
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/**
 * Memulai analisis audio dari stream mikrofon.
 * @param {MediaStream} stream stream yang berisi track audio
 * @param {{onPew?: Function, onBomb?: Function}} [handlers] callback saat tembakan / bom terdeteksi
 * @param {AudioContext} [audioCtx] konteks audio yang sudah dibuat dari gestur pengguna
 *   (lihat createAudioContext). Jika tidak diberikan, dibuat di sini.
 * @returns {{update: (now:number) => {level:number, floor:number, threshold:number, fired:boolean, pitchHz:number, bombFired:boolean, bombCooldownMs:number, bombCooldownLeftMs:number}, stop: () => void}}
 */
export function startAudioTriggers(stream, handlers = {}, audioCtx = createAudioContext()) {
  if (stream.getAudioTracks().length === 0) {
    throw new Error("Stream tidak memiliki track mikrofon.");
  }

  const cfg = CONFIG.shoot;
  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = cfg.fftSize;
  analyser.smoothingTimeConstant = 0;
  source.connect(analyser); // tidak disambung ke destination agar tidak terjadi feedback
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});

  const pcfg = CONFIG.pitch;
  const pitchAnalyser = audioCtx.createAnalyser();
  pitchAnalyser.fftSize = pcfg.fftSize;
  pitchAnalyser.smoothingTimeConstant = 0;
  source.connect(pitchAnalyser);
  const pitchBuffer = new Float32Array(pitchAnalyser.fftSize);
  let highCount = 0;
  let bombArmed = true;
  let lastBomb = -Infinity;
  let pitchHz = 0;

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

    // --- Deteksi nada tinggi -> bom ---
    const voiced = level >= Math.max(floor + pcfg.voicedMarginDb, pcfg.minDb);
    pitchHz = 0;
    if (voiced) {
      pitchAnalyser.getFloatTimeDomainData(pitchBuffer);
      const p = detectPitch(pitchBuffer, audioCtx.sampleRate, pcfg);
      if (p.clarity >= pcfg.minClarity) pitchHz = p.hz;
    }

    let bombFired = false;
    if (pitchHz >= pcfg.highHz) {
      highCount++;
    } else {
      highCount = 0;
      if (pitchHz < pcfg.highHz * pcfg.rearmRatio) bombArmed = true;
    }
    if (bombArmed && highCount >= pcfg.confirmFrames && now - lastBomb >= pcfg.cooldownMs) {
      bombArmed = false;
      lastBomb = now;
      highCount = 0;
      bombFired = true;
      handlers.onBomb?.(pitchHz);
    }

    // Sisa cooldown bom (0 = siap) dikirim keluar agar bisa ditampilkan di layar.
    const bombCooldownLeftMs = Math.max(0, pcfg.cooldownMs - (now - lastBomb));
    return {
      level,
      floor,
      threshold,
      fired,
      pitchHz,
      bombFired,
      bombCooldownMs: pcfg.cooldownMs,
      bombCooldownLeftMs,
    };
  }

  function stop() {
    source.disconnect();
    audioCtx.close().catch(() => {});
  }

  return { update, stop };
}