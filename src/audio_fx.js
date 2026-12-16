import { CONFIG } from "./config.js";

/**
- Memperkirakan frekuensi dasar (Hz) suara manusia dengan autokorelasi ternormalisasi (NSDF).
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
- Menganalisis ciri spektrum vokal untuk membedakan lafal "piw" (/i/+/w/) vs "boom" (/u/+/m/).
- - "piw" memiliki lembah di 500-1050 Hz dan puncak forman F2 di 1500-3400 Hz (brightnessDb tinggi).
- - "boom" memiliki energi pekat di 80-650 Hz (bassRatio tinggi) dan minim energi di atas 1200 Hz.
 */
function analyzePhoneticFeatures(freqDb, sampleRate, fftSize) {
  const binHz = sampleRate / fftSize;
  const bandPower = (hzStart, hzEnd) => {
    const i0 = Math.max(1, Math.floor(hzStart / binHz));
    const i1 = Math.min(freqDb.length - 1, Math.ceil(hzEnd / binHz));
    let sum = 0;
    for (let i = i0; i <= i1; i++) {
      const db = freqDb[i];
      if (Number.isFinite(db) && db > -100) sum += Math.pow(10, db / 10);
    }
    return sum;
  };

  const lowPower = bandPower(80, 650); // f0 + F1 + dengung nasal "m" pada "boom"
  const midPower = bandPower(500, 1050); // area vokal terbuka ("a"/"o")
  const upperPower = bandPower(900, 3500); // energi menengah-atas
  const highPower = bandPower(1500, 3400); // forman F2 vokal "i" pada "piw"

  const totalLowUpper = lowPower + upperPower;
  const bassRatio = totalLowUpper > 0 ? lowPower / totalLowUpper : 0;
  const brightnessDb =
    highPower > 0 && midPower > 0 ? 10 * Math.log10(highPower / midPower) : -40;

  return { bassRatio, brightnessDb };
}

export function createAudioContext() {
  const Ctor = window.AudioContext ?? window.webkitAudioContext;
  const ctx = new Ctor();
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/**
- Analisis suara dengan 3 zona warna tetap:
- - Zona Biru: diam (< pewMinDb)
- - Zona Kuning: suara manusia biasa (>= pewMinDb) + lafal "piw" -> Tembak peluru
- - Zona Merah: suara lebih keras (>= boomMinDb) + lafal "boom" -> Ledakkan Bom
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
  analyser.smoothingTimeConstant = 0.15;
  source.connect(analyser);
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});

  const buffer = new Float32Array(analyser.fftSize);
  const freqBuffer = new Float32Array(analyser.frequencyBinCount);

  let armed = true;
  let lastFire = -Infinity;
  let shotPeak = -100;

  let boomCount = 0;
  let bombArmed = true;
  let lastBomb = -Infinity;

  function setVoicePreset(preset) {
    if (!preset) return;
    cfg.minDb = preset.pewMinDb;
    bcfg.minDb = preset.boomMinDb;
    bcfg.minBassRatio = preset.boomBassRatio;
    pcfg.minHz = preset.minPitchHz;
    pcfg.maxHz = preset.maxPitchHz;
    boomCount = 0;
    bombArmed = true;
  }

  function adjustBombDb(deltaDb) {
    const minAllowed = cfg.minDb + 6;
    bcfg.minDb = Math.min(-4, Math.max(minAllowed, bcfg.minDb + deltaDb));
    boomCount = 0;
    bombArmed = true;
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

    const inYellowZone = level >= cfg.minDb;
    const inRedZone = level >= bcfg.minDb;

    let pitchHz = 0;
    let isHumanVoice = false;
    let bassRatio = 0;
    let brightnessDb = -40;

    if (inYellowZone) {
      const p = detectPitch(buffer, audioCtx.sampleRate, pcfg);
      if (p.clarity >= pcfg.minClarity && p.hz >= pcfg.minHz && p.hz <= pcfg.maxHz) {
        pitchHz = p.hz;
        isHumanVoice = true;
      }
      const feat = analyzePhoneticFeatures(freqBuffer, audioCtx.sampleRate, cfg.fftSize);
      bassRatio = feat.bassRatio;
      brightnessDb = feat.brightnessDb;
    }

    // 1. Deteksi lafal "BOOM" (Zona Merah: lebih keras dari "piw" + vokal bulat /u/+/m/)
    const isBoomPhoneme =
      inRedZone &&
      isHumanVoice &&
      bassRatio >= bcfg.minBassRatio &&
      brightnessDb <= bcfg.maxBrightnessDb;

    let bombFired = false;
    if (isBoomPhoneme) {
      boomCount++;
    } else {
      boomCount = Math.max(0, boomCount - 1);
      if (level < bcfg.minDb - bcfg.releaseDb) {
        bombArmed = true;
      }
    }

    const bombReady = now - lastBomb >= bcfg.cooldownMs;
    if (bombReady && bombArmed && boomCount >= bcfg.confirmFrames) {
      bombArmed = false;
      lastBomb = now;
      boomCount = 0;
      bombFired = true;
      handlers.onBomb?.(level);
    }

    // 2. Deteksi lafal "PIW" (Zona Kuning: suara manusia biasa + ciri forman vokal "i")
    const isPiwPhoneme =
      inYellowZone &&
      isHumanVoice &&
      brightnessDb >= cfg.minPiwBrightnessDb;

    if (!inYellowZone) {
      armed = true;
      shotPeak = level;
    } else if (!armed) {
      if (level > shotPeak) shotPeak = level;
      // Begitu volume turun sedikit di sela ucapan "piw" ke "piw", siap menembak peluru berikutnya
      if (shotPeak - level >= cfg.peakDropDb) {
        armed = true;
        shotPeak = level;
      }
    }

    const suppressPewForBoom = bombFired || isBoomPhoneme;
    let fired = false;
    if (!suppressPewForBoom && isPiwPhoneme && armed && now - lastFire >= cfg.cooldownMs) {
      armed = false;
      lastFire = now;
      shotPeak = level;
      fired = true;
      handlers.onPew?.(level);
    }

    let detectedSyllable = "diam";
    if (bombFired || isBoomPhoneme) detectedSyllable = "BOOM!";
    else if (isPiwPhoneme) detectedSyllable = "piw";
    else if (inYellowZone) detectedSyllable = "suara lain";

    const bombCooldownLeftMs = Math.max(0, bcfg.cooldownMs - (now - lastBomb));
    return {
      level,
      pewMinDb: cfg.minDb,
      boomMinDb: bcfg.minDb,
      inYellowZone,
      inRedZone,
      isPiwPhoneme,
      isBoomPhoneme,
      detectedSyllable,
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

  return { update, setVoicePreset, adjustBombDb, stop };
}
