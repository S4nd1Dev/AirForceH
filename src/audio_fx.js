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
- Mengukur "kecerahan" vokal untuk mengenali lafal "piw" (/i/+/w/):
- vokal "i" memiliki lembah di 500-1050 Hz dan puncak forman F2 di 1500-3400 Hz.
- @returns {number} brightnessDb (energi 1500-3400 Hz dibanding 500-1050 Hz)
 */
function measureBrightnessDb(freqDb, sampleRate, fftSize) {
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

  const midPower = bandPower(500, 1050); // area vokal terbuka ("a"/"o")
  const highPower = bandPower(1500, 3400); // forman F2 vokal "i" pada "piw"
  return highPower > 0 && midPower > 0 ? 10 * Math.log10(highPower / midPower) : -40;
}

export function createAudioContext() {
  const Ctor = window.AudioContext ?? window.webkitAudioContext;
  const ctx = new Ctor();
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/**
- Analisis suara:
- - Zona Biru: diam (volume < pewMinDb)
- - Zona Kuning: suara manusia biasa (volume >= pewMinDb) + lafal "piw" -> Tembak peluru
- - Nada Tinggi: suara manusia dengan pitch >= boomMinHz, ditahan beberapa frame -> Ledakkan Bom
-   (volume tidak lagi menentukan bom; cukup terdengar melewati garis kuning)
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

  let highCount = 0;
  let bombArmed = true;
  let lastBomb = -Infinity;

  /** Menerapkan preset mode suara. CONFIG adalah satu-satunya sumber nilai. */
  function setVoicePreset(preset) {
    if (!preset) return;
    cfg.minDb = preset.pewMinDb;
    bcfg.minHz = preset.boomMinHz;
    pcfg.minHz = preset.minPitchHz;
    pcfg.maxHz = preset.maxPitchHz;
    highCount = 0;
    bombArmed = true;
  }

  /** Menggeser garis merah pitch; dibatasi agar tetap di atas nada ngomong dan di bawah batas deteksi. */
  function adjustBombHz(deltaHz) {
    const minAllowed = pcfg.minHz + 60;
    const maxAllowed = pcfg.maxHz - 20;
    bcfg.minHz = Math.min(maxAllowed, Math.max(minAllowed, bcfg.minHz + deltaHz));
    highCount = 0;
    bombArmed = true;
    return bcfg.minHz;
  }

  /**
   * Analisis satu frame. Panggil dari game loop.
   * @param {number} now timestamp ms (performance.now / rAF)
   * @param {boolean} [suppress=false] true saat suara efek game sedang berbunyi (lihat sfx.js):
   *   pemicu tembak dan bom diabaikan agar suara dari speaker tidak terdengar mikrofon lalu
   *   memicu tembakan sendiri. Meter level tetap berjalan.
   */
  function update(now, suppress = false) {
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }

    analyser.getFloatTimeDomainData(buffer);
    analyser.getFloatFrequencyData(freqBuffer);

    let sum = 0;
    for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
    const level = toDb(Math.sqrt(sum / buffer.length));

    const inYellowZone = level >= cfg.minDb;
    // Semua keputusan pemicu memakai `listening`; `inYellowZone` hanya untuk tampilan meter.
    const listening = inYellowZone && !suppress;

    let pitchHz = 0;
    let isHumanVoice = false;
    let brightnessDb = -40;

    if (listening) {
      const p = detectPitch(buffer, audioCtx.sampleRate, pcfg);
      if (p.clarity >= pcfg.minClarity && p.hz >= pcfg.minHz && p.hz <= pcfg.maxHz) {
        pitchHz = p.hz;
        isHumanVoice = true;
      }
      brightnessDb = measureBrightnessDb(freqBuffer, audioCtx.sampleRate, cfg.fftSize);
    }

    // 1. Deteksi NADA TINGGI -> Bom (pitch di atas garis merah, bertahan confirmFrames)
    const isHighPitch = isHumanVoice && pitchHz >= bcfg.minHz;

    let bombFired = false;
    if (isHighPitch) {
      highCount++;
    } else {
      highCount = Math.max(0, highCount - 1);
      // Siap lagi setelah nada turun cukup jauh di bawah batas, atau suara berhenti
      if (!listening || (isHumanVoice && pitchHz < bcfg.minHz - bcfg.releaseHz)) {
        bombArmed = true;
      }
    }

    const bombReady = now - lastBomb >= bcfg.cooldownMs;
    if (bombReady && bombArmed && highCount >= bcfg.confirmFrames) {
      bombArmed = false;
      lastBomb = now;
      highCount = 0;
      bombFired = true;
      handlers.onBomb?.(pitchHz);
    }

    // 2. Deteksi lafal "PIW" (Zona Kuning: suara manusia biasa + ciri forman vokal "i")
    const isPiwPhoneme =
      listening &&
      isHumanVoice &&
      brightnessDb >= cfg.minPiwBrightnessDb;

    if (!listening) {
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

    // Nada tinggi disisihkan untuk bom, jadi tidak ikut menembak
    const suppressPewForBomb = bombFired || isHighPitch;
    let fired = false;
    if (!suppressPewForBomb && isPiwPhoneme && armed && now - lastFire >= cfg.cooldownMs) {
      armed = false;
      lastFire = now;
      shotPeak = level;
      fired = true;
      handlers.onPew?.(level);
    }

    let detectedSyllable = "diam";
    if (bombFired) detectedSyllable = "BOOM!";
    else if (isHighPitch) detectedSyllable = "nada tinggi";
    else if (isPiwPhoneme) detectedSyllable = "piw";
    else if (suppress && inYellowZone) detectedSyllable = "efek game";
    else if (inYellowZone) detectedSyllable = "suara lain";

    const bombCooldownLeftMs = Math.max(0, bcfg.cooldownMs - (now - lastBomb));
    return {
      level,
      pewMinDb: cfg.minDb,
      inYellowZone,
      isPiwPhoneme,
      isHighPitch,
      detectedSyllable,
      fired,
      pitchHz,
      boomMinHz: bcfg.minHz,
      pitchMinHz: pcfg.minHz,
      pitchMaxHz: pcfg.maxHz,
      bombFired,
      bombCooldownMs: bcfg.cooldownMs,
      bombCooldownLeftMs,
    };
  }

  function stop() {
    source.disconnect();
    audioCtx.close().catch(() => {});
  }

  return { update, setVoicePreset, adjustBombHz, stop };
}