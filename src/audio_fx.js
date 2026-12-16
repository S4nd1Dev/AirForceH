import { CONFIG } from "./config.js";

/**
- Memperkirakan frekuensi dasar (Hz) dengan autokorelasi ternormalisasi (NSDF).
- @param {Float32Array} buf waveform time-domain
- @param {number} sampleRate
- @param {{window:number, minHz:number, maxHz:number}} cfg
- @returns {{hz:number, clarity:number}}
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

function toDb(rms) {
  return rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100;
}

export function createAudioContext() {
  const Ctor = window.AudioContext ?? window.webkitAudioContext;
  const ctx = new Ctor();
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/**
- Memulai analisis audio dari stream mikrofon.
- - Suara pelan/rendah (>= shootThreshold dan < bombThreshold) -> Tembak ("pew")
- - Suara keras / teriak (>= bombThreshold) -> Bom ("BOOM!"), sekaligus menahan tembakan biasa agar tidak bentrok.
 */
export function startAudioTriggers(stream, handlers = {}, audioCtx = createAudioContext()) {
  if (stream.getAudioTracks().length === 0) {
    throw new Error("Stream tidak memiliki track mikrofon.");
  }

  const cfg = CONFIG.shoot;
  const bcfg = CONFIG.bombTrigger;
  const pcfg = CONFIG.pitch;

  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = cfg.fftSize;
  analyser.smoothingTimeConstant = 0;
  source.connect(analyser);
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});

  const pitchAnalyser = audioCtx.createAnalyser();
  pitchAnalyser.fftSize = pcfg.fftSize;
  pitchAnalyser.smoothingTimeConstant = 0;
  source.connect(pitchAnalyser);
  const pitchBuffer = new Float32Array(pitchAnalyser.fftSize);

  const buffer = new Float32Array(analyser.fftSize);
  let floor = cfg.initialFloorDb;

  // State tembakan
  let armed = true;
  let lastFire = -Infinity;
  let shotPeak = -100;

  // State bom (suara keras)
  let loudCount = 0;
  let bombArmed = true;
  let lastBomb = -Infinity;
  let pitchHz = 0;

  function setVoicePreset(preset) {
    if (!preset) return;
    bcfg.marginDb = preset.bombMarginDb;
    bcfg.minDb = preset.bombMinDb;
    pcfg.highHz = preset.highHz;
    loudCount = 0;
    bombArmed = true;
  }

  function setHighHz(hz) {
    pcfg.highHz = hz;
  }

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
    const bombThreshold = Math.max(floor + bcfg.marginDb, bcfg.minDb);

    // 1. Cek pemicu BOM terlebih dahulu (suara keras / teriak)
    let bombFired = false;
    if (level >= bombThreshold) {
      loudCount++;
    } else {
      loudCount = 0;
      if (level < bombThreshold - bcfg.releaseDb) {
        bombArmed = true;
      }
    }

    if (bombArmed && loudCount >= bcfg.confirmFrames && now - lastBomb >= bcfg.cooldownMs) {
      bombArmed = false;
      lastBomb = now;
      loudCount = 0;
      bombFired = true;
      // Kunci tembakan sesaat agar teriakan bom tidak ikut menembakkan peluru
      armed = false;
      lastFire = now;
      handlers.onBomb?.(level);
    }

    // 2. Cek pemicu TEMBAK (suara pelan/rendah).
    // Jika suara sudah masuk zona keras bom, jangan picu tembakan biasa agar tidak aktif bersamaan.
    const isShoutingForBomb = level >= bombThreshold || bombFired;

    if (level < threshold) {
      floor += (level - floor) * cfg.floorAdapt;
      armed = true;
    } else if (!armed && !isShoutingForBomb) {
      if (level > shotPeak) shotPeak = level;
      if (shotPeak - level >= cfg.peakDropDb) {
        armed = true;
      }
    }

    let fired = false;
    if (!isShoutingForBomb && armed && level >= threshold && now - lastFire >= cfg.cooldownMs) {
      armed = false;
      lastFire = now;
      shotPeak = level;
      fired = true;
      handlers.onPew?.(level);
    }

    // 3. Pembacaan nada (Hz) untuk info di HUD
    const voiced = level >= Math.max(floor + pcfg.voicedMarginDb, pcfg.minDb);
    pitchHz = 0;
    if (voiced) {
      pitchAnalyser.getFloatTimeDomainData(pitchBuffer);
      const p = detectPitch(pitchBuffer, audioCtx.sampleRate, pcfg);
      if (p.clarity >= pcfg.minClarity) pitchHz = p.hz;
    }

    const bombCooldownLeftMs = Math.max(0, bcfg.cooldownMs - (now - lastBomb));
    return {
      level,
      floor,
      threshold,
      bombThreshold,
      fired,
      pitchHz,
      bombFired,
      bombCooldownMs: bcfg.cooldownMs,
      bombCooldownLeftMs,
    };
  }

  function stop() {
    source.disconnect();
    audioCtx.close().catch(() => {});
  }

  return { update, setVoicePreset, setHighHz, stop };
}
