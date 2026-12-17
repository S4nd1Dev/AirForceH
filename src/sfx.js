/**
 * Modul suara efek: semua bunyi game disintesis langsung dengan Web Audio API
 * (osilator + noise + filter), jadi tidak ada file audio dan tidak ada masalah hak cipta.
 *
 * Jalur audio:
 *   suara efek -> compressor -> master -+-> speaker (bisa dimatikan)
 *                                       +-> rekaman (selalu)
 *   mikrofon ---------------------------+-> rekaman (selalu)
 * Rekaman video memakai stream campuran ini (recordStream), jadi video berisi suara efek
 * dan suaramu, sinkron dengan gambar, walaupun speaker sedang dimatikan.
 *
 * Masalah umum: suara efek dari speaker bisa terdengar kembali oleh mikrofon lalu memicu
 * tembakan atau bom sendiri. Penangkalnya:
 * 1. Setiap efek membuat "jendela peredam" (guardUntil); selama jendela itu pemicu suara
 *    diabaikan oleh audio_fx.js. Jendela hanya aktif di mode "speaker".
 * 2. Efek dibuat pendek, dan nada yang stabil dihindari karena bisa terbaca sebagai nada bom.
 * 3. Mode "headset" (tanpa peredam) dan "senyap" (speaker mati, rekaman tetap bersuara).
 */

/** Volume master (0..1) dan batas suara yang boleh berbunyi bersamaan. */
const MASTER_VOLUME = 0.7;
const MAX_VOICES = 20;

/** Mode keluaran suara efek, berurutan untuk tombol ganti mode. */
export const SFX_MODES = ["speaker", "headset", "senyap"];

/** Nilai terkecil yang aman untuk exponentialRamp (nilai 0 tidak boleh dipakai). */
const FLOOR = 0.0001;

/**
 * Aturan tiap efek: guard = lama jendela peredam (ms), gap = jeda minimum antar-pemutaran
 * efek yang sama (ms), critical = tetap berbunyi walau suara sedang penuh.
 */
const SPEC = {
  shoot: { guard: 120, gap: 60 },
  hit: { guard: 70, gap: 50 },
  kill: { guard: 160, gap: 45 },
  enemyShoot: { guard: 100, gap: 70 },
  dashWarn: { guard: 350, gap: 300 },
  dash: { guard: 350, gap: 300 },
  playerHit: { guard: 450, gap: 150, critical: true },
  bomb: { guard: 900, gap: 500, critical: true },
  bombReady: { guard: 400, gap: 1000 },
  combo: { guard: 350, gap: 200 },
  escape: { guard: 250, gap: 120 },
  gameover: { guard: 1000, gap: 1500, critical: true },
  start: { guard: 500, gap: 1000, critical: true },
};

/**
 * Membuat sistem suara efek di atas AudioContext yang sudah ada.
 * @param {AudioContext} audioCtx konteks audio (sama dengan yang dipakai deteksi mikrofon)
 * @param {MediaStream} micStream stream mikrofon, untuk dicampur ke rekaman
 * @returns {{
 *   play: (name: string, info?: object) => void,
 *   recordStream: MediaStream,
 *   guardUntil: number,
 *   mode: string,
 *   setMode: (mode: string) => void,
 *   stop: () => void
 * }}
 */
export function createSfx(audioCtx, micStream) {
  // --- Graf audio ---
  const input = audioCtx.createGain();
  const comp = audioCtx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 6;
  comp.attack.value = 0.003;
  comp.release.value = 0.15;
  const master = audioCtx.createGain();
  master.gain.value = MASTER_VOLUME;
  const speakerGain = audioCtx.createGain();
  const recordDest = audioCtx.createMediaStreamDestination();
  const micSource = audioCtx.createMediaStreamSource(micStream);
  const micGain = audioCtx.createGain();

  input.connect(comp);
  comp.connect(master);
  master.connect(speakerGain);
  speakerGain.connect(audioCtx.destination);
  master.connect(recordDest);
  micSource.connect(micGain);
  micGain.connect(recordDest);

  // Noise putih 2 detik yang dipakai ulang oleh semua efek berbunyi desis/ledakan.
  // Panjangnya harus > titik awal acak (maks. 0.8 dtk) + durasi efek terpanjang (~0.9 dtk).
  const noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate * 2, audioCtx.sampleRate);
  const noiseData = noiseBuffer.getChannelData(0);
  for (let i = 0; i < noiseData.length; i++) noiseData[i] = Math.random() * 2 - 1;

  let mode = "speaker";
  let guardUntilMs = 0;
  let active = 0;
  const lastPlayed = {};

  /**
   * Mendaftarkan satu suara aktif dan melepasnya saat sumbernya selesai.
   * @param {AudioScheduledSourceNode} src
   */
  function track(src) {
    active++;
    src.onended = () => {
      active--;
    };
  }

  /**
   * Selubung volume: naik cepat ke puncak lalu meluruh eksponensial.
   * @param {AudioParam} param
   * @param {number} t0 waktu mulai (detik, jam AudioContext)
   * @param {number} attack lama naik
   * @param {number} peak volume puncak
   * @param {number} decay lama meluruh
   */
  function envelope(param, t0, attack, peak, decay) {
    param.setValueAtTime(FLOOR, t0);
    param.exponentialRampToValueAtTime(Math.max(FLOOR, peak), t0 + attack);
    param.exponentialRampToValueAtTime(FLOOR, t0 + attack + decay);
  }

  /**
   * Nada osilator dengan sapuan frekuensi.
   * @param {{type?:OscillatorType, f0:number, f1?:number, dur:number, vol:number, at?:number,
   *   attack?:number, lp?:number}} o
   */
  function tone(o) {
    const t0 = audioCtx.currentTime + (o.at ?? 0);
    const attack = o.attack ?? 0.004;
    const osc = audioCtx.createOscillator();
    osc.type = o.type ?? "sine";
    osc.frequency.setValueAtTime(Math.max(20, o.f0), t0);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t0 + o.dur);
    const g = audioCtx.createGain();
    envelope(g.gain, t0, attack, o.vol, o.dur);
    let tail = osc;
    if (o.lp) {
      const lp = audioCtx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = o.lp;
      osc.connect(lp);
      tail = lp;
    }
    tail.connect(g);
    g.connect(input);
    track(osc);
    osc.start(t0);
    osc.stop(t0 + attack + o.dur + 0.03);
  }

  /**
   * Semburan noise yang disaring, dengan sapuan frekuensi filter.
   * @param {{type?:BiquadFilterType, f0:number, f1?:number, q?:number, dur:number, vol:number,
   *   at?:number, attack?:number}} o
   */
  function noise(o) {
    const t0 = audioCtx.currentTime + (o.at ?? 0);
    const attack = o.attack ?? 0.004;
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;
    const f = audioCtx.createBiquadFilter();
    f.type = o.type ?? "lowpass";
    f.Q.value = o.q ?? 0.7;
    f.frequency.setValueAtTime(Math.max(20, o.f0), t0);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t0 + attack + o.dur);
    const g = audioCtx.createGain();
    envelope(g.gain, t0, attack, o.vol, o.dur);
    src.connect(f);
    f.connect(g);
    g.connect(input);
    track(src);
    src.start(t0, Math.random() * 0.8);
    src.stop(t0 + attack + o.dur + 0.03);
  }

  /** Variasi nada acak kecil agar suara berulang tidak terasa monoton. */
  const vary = () => 0.94 + Math.random() * 0.12;

  /** Resep tiap efek. */
  const SOUNDS = {
    // Laser pemain: sapuan turun yang cepat.
    shoot() {
      const v = vary();
      tone({ type: "sawtooth", f0: 1400 * v, f1: 260 * v, dur: 0.11, vol: 0.2, lp: 3500 });
      tone({ type: "sine", f0: 2000 * v, f1: 800 * v, dur: 0.03, vol: 0.08 });
    },
    // Peluru mengenai musuh yang belum hancur.
    hit() {
      tone({ type: "triangle", f0: 320, f1: 140, dur: 0.06, vol: 0.16 });
      noise({ type: "bandpass", f0: 2500, q: 1, dur: 0.04, vol: 0.1 });
    },
    // Musuh hancur; musuh besar (info.big) lebih panjang dan lebih berat.
    kill(info) {
      const s = info?.big ? 1.5 : 1;
      noise({ type: "lowpass", f0: 2200, f1: 250, dur: 0.28 * s, vol: 0.4 });
      tone({ type: "sine", f0: 150, f1: 45, dur: 0.22 * s, vol: 0.45 });
      noise({ type: "bandpass", f0: 3500, q: 0.8, dur: 0.08, vol: 0.12 });
    },
    // Tembakan musuh: lebih rendah dan lebih "serak" daripada laser pemain.
    enemyShoot() {
      tone({ type: "sawtooth", f0: 620, f1: 210, dur: 0.16, vol: 0.13, lp: 1600 });
      tone({ type: "square", f0: 310, f1: 105, dur: 0.16, vol: 0.06, lp: 900 });
    },
    // Peringatan dasher akan menukik: dua bip pendek.
    dashWarn() {
      tone({ type: "square", f0: 1100, dur: 0.07, vol: 0.1, lp: 4000 });
      tone({ type: "square", f0: 1100, dur: 0.07, vol: 0.1, lp: 4000, at: 0.13 });
    },
    // Dasher menukik: desis yang menguat.
    dash() {
      noise({ type: "bandpass", f0: 300, f1: 3000, q: 2, dur: 0.4, vol: 0.2, attack: 0.15 });
    },
    // Pesawat terkena: benturan berat.
    playerHit() {
      noise({ type: "lowpass", f0: 1800, f1: 150, dur: 0.4, vol: 0.5 });
      tone({ type: "sawtooth", f0: 280, f1: 55, dur: 0.38, vol: 0.35, lp: 900 });
      tone({ type: "square", f0: 90, f1: 40, dur: 0.3, vol: 0.2, lp: 400 });
    },
    // Bom: dentuman rendah + ledakan noise + retakan di awal.
    bomb() {
      tone({ type: "sine", f0: 110, f1: 28, dur: 1.0, vol: 0.8, attack: 0.01 });
      noise({ type: "lowpass", f0: 4000, f1: 120, dur: 0.9, vol: 0.55 });
      noise({ type: "bandpass", f0: 900, f1: 90, q: 0.8, dur: 0.6, vol: 0.28 });
      tone({ type: "sawtooth", f0: 1500, f1: 100, dur: 0.18, vol: 0.22, lp: 3000 });
    },
    // Cooldown bom selesai: dua nada lonceng.
    bombReady() {
      tone({ type: "sine", f0: 880, dur: 0.18, vol: 0.1 });
      tone({ type: "sine", f0: 1320, dur: 0.22, vol: 0.1, at: 0.09 });
    },
    // Pengali kombo naik: arpeggio naik, makin tinggi untuk pengali lebih besar.
    combo(info) {
      const k = 1 + 0.12 * Math.max(0, (info?.mult ?? 2) - 2);
      [523, 659, 784].forEach((f, i) => {
        tone({ type: "sine", f0: f * k, dur: 0.09, vol: 0.12, at: i * 0.07 });
      });
    },
    // Musuh lolos: nada turun lesu.
    escape() {
      tone({ type: "triangle", f0: 360, f1: 190, dur: 0.2, vol: 0.18, lp: 1200 });
    },
    // Game over: empat nada turun dan dengung rendah.
    gameover() {
      [392, 330, 262, 196].forEach((f, i) => {
        tone({ type: "sawtooth", f0: f, dur: 0.22, vol: 0.25, lp: 1500, at: i * 0.2 });
      });
      tone({ type: "sine", f0: 98, f1: 70, dur: 0.9, vol: 0.28, at: 0.7 });
    },
    // Ronde dimulai: arpeggio naik pendek dan desis.
    start() {
      [440, 554, 659, 880].forEach((f, i) => {
        tone({ type: "triangle", f0: f, dur: 0.12, vol: 0.14, at: i * 0.075 });
      });
      noise({ type: "bandpass", f0: 600, f1: 3500, q: 1.5, dur: 0.25, vol: 0.1, attack: 0.1 });
    },
  };

  /**
   * Memutar satu efek. Nama tidak dikenal, efek yang terlalu rapat, dan efek biasa saat
   * suara sedang penuh akan dilewati.
   * @param {string} name kunci di SPEC/SOUNDS
   * @param {object} [info] data tambahan (mis. {big} untuk kill, {mult} untuk combo)
   */
  function play(name, info) {
    const spec = SPEC[name];
    const recipe = SOUNDS[name];
    if (!spec || !recipe) return;
    if (audioCtx.state === "closed") return;

    const nowMs = performance.now();
    if (nowMs - (lastPlayed[name] ?? -Infinity) < spec.gap) return;
    if (!spec.critical && active >= MAX_VOICES) return;
    lastPlayed[name] = nowMs;

    recipe(info);
    guardUntilMs = Math.max(guardUntilMs, nowMs + spec.guard);
  }

  /**
   * Mengganti mode keluaran: "speaker" (peredam aktif), "headset" (tanpa peredam),
   * atau "senyap" (speaker mati, rekaman tetap berisi suara efek).
   * @param {string} next
   */
  function setMode(next) {
    if (!SFX_MODES.includes(next)) return;
    mode = next;
    speakerGain.gain.value = next === "senyap" ? 0 : 1;
  }

  /** Melepas semua sambungan. Panggil sebelum AudioContext ditutup. */
  function stop() {
    micSource.disconnect();
    input.disconnect();
  }

  return {
    play,
    recordStream: recordDest.stream,
    /** Waktu (performance.now) sampai pemicu suara harus diabaikan; 0 jika peredam tidak aktif. */
    get guardUntil() {
      return mode === "speaker" ? guardUntilMs : 0;
    },
    get mode() {
      return mode;
    },
    setMode,
    stop,
  };
}