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

/**
- Menghitung rasio energi frekuensi rendah/berat ("BOOM"/"DUARR": 100-900 Hz)
- terhadap frekuensi tinggi/tajam ("piww": 1500-4500 Hz).
- @param {Float32Array} freqDb array dBFS dari analyser.getFloatFrequencyData()
- @param {number} sampleRate
- @param {number} fftSize
- @returns {number} 0..1 (mendekati 1 = suara berat/bass, mendekati 0 = suara tajam/tinggi)
 */
function computeBassRatio(freqDb, sampleRate, fftSize) {
  const binHz = sampleRate / fftSize;
  const lowStart = Math.max(1, Math.floor(100 / binHz));
  const lowEnd = Math.min(freqDb.length - 1, Math.ceil(900 / binHz));
  const highStart = Math.max(lowEnd + 1, Math.floor(1500 / binHz));
  const highEnd = Math.min(freqDb.length - 1, Math.ceil(4500 / binHz));

  let lowPower = 0;
  for (let i = lowStart; i <= lowEnd; i++) {
    const db = freqDb[i];
    if (Number.isFinite(db) && db > -100) lowPower += Math.pow(10, db / 10);
  }

  let highPower = 0;
  for (let i = highStart; i <= highEnd; i++) {
    const db = freqDb[i];
    if (Number.isFinite(db) && db > -100) highPower += Math.pow(10, db / 10);
  }

  const total = lowPower + highPower;
  return total > 0 ? lowPower / total : 0;
}

export function createAudioContext() {
  const Ctor = window.AudioContext ?? window.webkitAudioContext;
  const ctx = new Ctor();
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/**
- Memulai analisis audio dari stream mikrofon.
- - Ucapan "piw" (lonjakan volume, frekuensi tajam) -> Tembak beruntun
- - Teriakan berat & keras ("BOOM!" / "DUARR!") -> Bom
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
  const freqBuffer = new Float32Array(analyser.frequencyBinCount);
  let floor = cfg.initialFloorDb;

  // State tembakan ("piw")
  let armed = true;
  let lastFire = -Infinity;
  let shotPeak = -100;

  // State bom ("BOOM!")
  let loudBassCount = 0;
  let bombArmed = true;
  let lastBomb = -Infinity;
  let pitchHz = 0;

  function setVoicePreset(preset) {
    if (!preset) return;
    bcfg.marginDb = preset.bombMarginDb;
    bcfg.minDb = preset.bombMinDb;
    if (typeof preset.minBassRatio === "number") {
      bcfg.minBassRatio = preset.minBassRatio;
    }
    pcfg.highHz = preset.highHz;
    loudBassCount = 0;
    bombArmed = true;
  }

  function adjustBombDb(deltaDb) {
    bcfg.minDb = Math.min(-4, Math.max(-40, bcfg.minDb + deltaDb));
    bcfg.marginDb = Math.min(45, Math.max(14, bcfg.marginDb + deltaDb));
  }

  function setHighHz(hz) {
    pcfg.highHz = hz;
  }

  function update(now) {
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }

    analyser.getFloatTimeDomainData(buffer);
    analyser.getFloatFrequencyData(freqBuffer);

    let sum = 0;
    for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
    const level = toDb(Math.sqrt(sum / buffer.length));
    const bassRatio = computeBassRatio(freqBuffer, audioCtx.sampleRate, analyser.fftSize);

    // 1. Update noise floor secara asimetris
    if (level < floor) {
      floor += (level - floor) * cfg.floorAdaptDown;
    } else if (level < floor + cfg.marginDb) {
      floor += (level - floor) * cfg.floorAdaptUp;
    }
    floor = Math.min(-32, Math.max(-85, floor));

    const threshold = Math.max(floor + cfg.marginDb, cfg.minDb);
    const bombThreshold = Math.max(floor + bcfg.marginDb, bcfg.minDb);
    const bombReady = now - lastBomb >= bcfg.cooldownMs;

    // 2. Deteksi BOM: harus KERAS (>= bombThreshold) DAN BERAT/NGE-BASS (bassRatio >= minBassRatio).
    // Ucapan "piww" punya bassRatio rendah (banyak frekuensi tinggi dari huruf "i"), jadi tidak akan memicu bom.
    const isBombCandidate = level >= bombThreshold && bassRatio >= bcfg.minBassRatio;
    let bombFired = false;

    if (isBombCandidate) {
      loudBassCount++;
    } else {
      loudBassCount = Math.max(0, loudBassCount - 1);
      if (level < bombThreshold - bcfg.releaseDb) {
        bombArmed = true;
      }
    }

    if (bombReady && bombArmed && loudBassCount >= bcfg.confirmFrames) {
      bombArmed = false;
      lastBomb = now;
      loudBassCount = 0;
      bombFired = true;
      handlers.onBomb?.(level);
    }

    // 3. Deteksi TEMBAK ("piw, piw, piw")
    if (level < threshold) {
      armed = true;
      shotPeak = level;
    } else if (!armed) {
      if (level > shotPeak) shotPeak = level;
      if (shotPeak - level >= cfg.peakDropDb) {
        armed = true;
        shotPeak = level;
      }
    }

    // Hanya tahan tembakan biasa ketika teriakan bass bom sedang berlangsung
    const suppressShot = bombFired || (bombReady && loudBassCount >= 3);

    let fired = false;
    if (!suppressShot && armed && level >= threshold && now - lastFire >= cfg.cooldownMs) {
      armed = false;
      lastFire = now;
      shotPeak = level;
      fired = true;
      handlers.onPew?.(level);
    }

    // 4. Pembacaan nada (Hz) untuk info di HUD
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
      bassRatio,
      minBassRatio: bcfg.minBassRatio,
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

  return { update, setVoicePreset, adjustBombDb, setHighHz, stop };
}
