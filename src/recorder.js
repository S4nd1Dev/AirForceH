import { CONFIG } from "./config.js";

/** Urutan format yang dicoba; yang pertama didukung browser akan dipakai. */
const MIME_CANDIDATES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
  "video/mp4", // Safari
];

/**
 * Modul recorder: merekam canvas game + audio menjadi satu video bersuara (MediaRecorder).
 *
 * Gambar dan suara dimasukkan ke SATU MediaRecorder, jadi browser yang menyinkronkan
 * timestamp keduanya. Video tidak pernah diunggah; hasilnya hanya diunduh lokal oleh pemain.
 */
export class GameRecorder {
  /**
   * @param {HTMLCanvasElement} canvas canvas yang direkam (apa pun yang tergambar ikut terekam)
   * @param {MediaStream} audioStream stream yang berisi track audio untuk direkam
   */
  constructor(canvas, audioStream) {
    this.canvas = canvas;
    this.audioStream = audioStream;
    /** @type {MediaRecorder | null} */
    this.recorder = null;
    /** @type {MediaStream | null} */
    this.stream = null;
    /** @type {Blob[]} */
    this.chunks = [];
    this.startedAt = 0;
    this.mimeType = GameRecorder.pickMimeType();
  }

  /**
   * Apakah browser mendukung perekaman canvas + audio.
   * @returns {boolean}
   */
  static isSupported() {
    return (
      typeof MediaRecorder !== "undefined" &&
      typeof HTMLCanvasElement.prototype.captureStream === "function"
    );
  }

  /**
   * Memilih format rekaman pertama yang didukung browser.
   * @returns {string} mime type, atau "" agar browser memilih sendiri
   */
  static pickMimeType() {
    if (typeof MediaRecorder === "undefined") return "";
    return MIME_CANDIDATES.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
  }

  /** @returns {boolean} true jika sedang merekam */
  get recording() {
    return this.recorder?.state === "recording";
  }

  /** @returns {number} lama rekaman berjalan, dalam detik */
  get elapsedSec() {
    return this.recording ? (performance.now() - this.startedAt) / 1000 : 0;
  }

  /**
   * Mulai merekam: track video dari canvas digabung dengan track audio.
   */
  start() {
    if (this.recording) return;
    this.stream = new MediaStream([
      ...this.canvas.captureStream(CONFIG.record.fps).getVideoTracks(),
      ...this.audioStream.getAudioTracks(),
    ]);
    this.chunks = [];
    this.recorder = new MediaRecorder(this.stream, {
      mimeType: this.mimeType || undefined,
      videoBitsPerSecond: CONFIG.record.videoBitsPerSecond,
    });
    this.recorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data);
    };
    this.recorder.start(1000); // potong per 1 detik agar data tidak menumpuk di satu blok
    this.startedAt = performance.now();
  }

  /**
   * Berhenti merekam dan mengembalikan hasilnya.
   * @returns {Promise<Blob | null>} null jika tidak sedang merekam
   */
  stop() {
    return new Promise((resolve) => {
      const rec = this.recorder;
      if (!rec || rec.state === "inactive") {
        resolve(null);
        return;
      }
      rec.onstop = () => {
        // Hanya track video hasil captureStream yang dihentikan. Track audio JANGAN dihentikan
        // karena itu track mikrofon asli yang masih dipakai deteksi suara.
        this.stream?.getVideoTracks().forEach((t) => t.stop());
        const blob = new Blob(this.chunks, { type: rec.mimeType });
        this.chunks = [];
        this.recorder = null;
        this.stream = null;
        resolve(blob);
      };
      rec.stop();
    });
  }
}

/**
 * Mengunduh blob sebagai file lewat tautan sementara.
 * @param {Blob} blob
 * @param {string} [baseName="nosedive-ace"] awalan nama file
 */
export function downloadBlob(blob, baseName = "nosedive-ace") {
  const ext = blob.type.includes("mp4") ? "mp4" : "webm";
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${baseName}-${stamp}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}