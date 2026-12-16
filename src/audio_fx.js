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
- Analisis suara dengan batas TETAP (statis):
- - Nada rendah (pewMinHz <= Hz < boomMinHz) -> Tembak ("piw")
- - Nada tinggi (Hz >= boomMinHz) -> Bom ("BOOM")
 */
export function startAudioTriggers(stream, handlers = {}, audioCtx = createAudioContext()) {
  if (stream.getAudioTracks().length === 0) {
    throw new Error("Stream tidak memiliki track mikrofon.");
  }

  const cfg = CONFIG.shoot;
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

  let armed = true;
  let lastFire = -Infinity;
  let shotPeak = -100;

  let highCount = 0;
  let bombArmed = true;
  let lastBomb = -Infinity;

  function setVoicePreset(preset) {
    if (!preset) return;
    cfg.pewMinHz = preset.pewMinHz;
    pcfg.highHz = preset.boomMinHz;
    highCount = 0;
    bombArmed = true;
  }

  function adjustBombHz(deltaHz) {
    const minAllowed = cfg.pewMinHz + 10;
    pcfg.highHz = Math.min(500, Math.max(minAllowed, pcfg.highHz + deltaHz));
    highCount = 0;
    bombArmed = true;
  }

  function update(now) {
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }

    analyser.getFloatTimeDomainData(buffer);
    let sum = 0;
    for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
    const level = toDb(Math.sqrt(sum / buffer.length));

    const voiced = level >= cfg.minDb;
    let pitchHz = 0;

    if (voiced) {
      pitchAnalyser.getFloatTimeDomainData(pitchBuffer);
      const p = detectPitch(pitchBuffer, audioCtx.sampleRate, pcfg);
      if (p.clarity >= pcfg.minClarity) {
        pitchHz = p.hz;
      }
    }

    // 1. Cek BOM: nada tinggi (>= highHz, misal >= 165 Hz untuk cowo)
    const isHighPitch = voiced && pitchHz >= pcfg.highHz;
    let bombFired = false;

    if (isHighPitch) {
      highCount++;
    } else {
      highCount = 0;
      if (!voiced || pitchHz < pcfg.highHz - 10) {
        bombArmed = true;
      }
    }

    if (bombArmed && highCount >= pcfg.confirmFrames && now - lastBomb >= pcfg.cooldownMs) {
      bombArmed = false;
      lastBomb = now;
      highCount = 0;
      bombFired = true;
      handlers.onBomb?.(pitchHz);
    }

    // 2. Cek TEMBAK ("piw"): nada rendah (pewMinHz <= pitchHz < highHz, misal 95 - 164 Hz)
    const isLowPitch = voiced && pitchHz >= cfg.pewMinHz && pitchHz < pcfg.highHz;

    if (!isLowPitch) {
      armed = true;
      shotPeak = level;
    } else if (!armed) {
      if (level > shotPeak) shotPeak = level;
      if (shotPeak - level >= cfg.peakDropDb) {
        armed = true;
        shotPeak = level;
      }
    }

    let fired = false;
    if (!bombFired && isLowPitch && armed && now - lastFire >= cfg.cooldownMs) {
      armed = false;
      lastFire = now;
      shotPeak = level;
      fired = true;
      handlers.onPew?.(pitchHz);
    }

    const bombCooldownLeftMs = Math.max(0, pcfg.cooldownMs - (now - lastBomb));
    return {
      level,
      voiced,
      minDb: cfg.minDb,
      pewMinHz: cfg.pewMinHz,
      boomMinHz: pcfg.highHz,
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

  return { update, setVoicePreset, adjustBombHz, stop };
}
