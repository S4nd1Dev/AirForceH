import { CONFIG } from "./config.js";

/**
- Memperkirakan frekuensi dasar (Hz) dengan autokorelasi ternormalisasi (NSDF).
- Memilih puncak pertama yang mendekati puncak tertinggi untuk menghindari kesalahan oktaf.
- @param {Float32Array} buf waveform time-domain
- @param {number} sampleRate
- @param {{window:number, minHz:number, maxHz:number}} cfg
- @returns {{hz:number, clarity:number}} hz = 0 jika tidak ada nada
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

  for (let lag = minLag + 1; lag <= maxLag; lag++) {
    const v = nsdf[lag];
    if (v >= 0.9 * best && v >= nsdf[lag - 1] && v >= nsdf[lag + 1]) {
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
- Mengubah amplitudo RMS (0..1) ke desibel full scale.
- @param {number} rms
- @returns {number} dBFS, dibatasi minimum -100
 */
function toDb(rms) {
  return rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100;
}

/**
- Membuat AudioContext dan langsung mengaktifkannya (resume).
- @returns {AudioContext}
 */
export function createAudioContext() {
  const Ctor = window.AudioContext ?? window.webkitAudioContext;
  const ctx = new Ctor();
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/**
- Memulai analisis audio dari stream mikrofon.
- @param {MediaStream} stream stream yang berisi track audio
- @param {{onPew?: Function, onBomb?: Function}} [handlers] callback saat tembakan / bom terdeteksi
- @param {AudioContext} [audioCtx] konteks audio yang sudah dibuat dari gestur pengguna
- @returns {{update: Function, setHighHz: (hz:number) => void, stop: () => void}}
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
  source.connect(analyser);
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
  let shotPeak = -100;

  /**
- Mengubah ambang frekuensi bom secara langsung (dipakai saat ganti mode Cowo/Cewe).
- @param {number} hz
   */
  function setHighHz(hz) {
    pcfg.highHz = hz;
    highCount = 0;
    bombArmed = true;
  }

  /**
- Analisis satu frame. Panggil dari game loop.
- @param {number} now timestamp ms (performance.now / rAF)
   */
  function update(now) {
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }

    analyser.getFloatTimeDomainData(buffer);
    let sum = 0;
    for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
    const level = toDb(Math.sqrt(sum / buffer.length));

    if (level < floor) {
      floor += (level - floor) * 0.2;
    }

    const threshold = Math.max(floor + cfg.marginDb, cfg.minDb);

    // Saat suasana di bawah ambang tembak, perbarui noise floor dan pastikan trigger siap.
    if (level < threshold) {
      floor += (level - floor) * cfg.floorAdapt;
      armed = true;
    } else if (!armed) {
      // Lacak puncak suara "piw" saat ini; begitu volume turun 6 dB di sela suku kata, langsung siap tembak lagi.
      if (level > shotPeak) shotPeak = level;
      if (shotPeak - level >= cfg.peakDropDb) {
        armed = true;
      }
    }

    let fired = false;
    if (armed && level >= threshold && now - lastFire >= cfg.cooldownMs) {
      armed = false;
      lastFire = now;
      shotPeak = level;
      fired = true;
      handlers.onPew?.(level);
    }

    // --- Deteksi nada tinggi yang ditahan -> bom ---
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

  return { update, setHighHz, stop };
}
