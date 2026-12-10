import { CONFIG } from "./config.js";
import { FpsMeter } from "./fps.js";
import { openMedia } from "./capture.js";
import { initLandmarker, getNosePosition } from "./landmark.js";
import { startAudioTriggers } from "./audio_fx.js";
import { createGame, updateGame, drawGame } from "./game.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const video = document.getElementById("cam");
const fpsEl = document.getElementById("fps");
const latencyEl = document.getElementById("latency");
const overlay = document.getElementById("overlay");
const startBtn = document.getElementById("start-btn");
const statusEl = document.getElementById("status");
const exitBtn = document.getElementById("exit-btn");

const fpsMeter = new FpsMeter();
const game = createGame();
let lastTime = performance.now();
let running = false;
/** @type {ReturnType<typeof startAudioTriggers> | null} */
let audio = null;
let lastAudio = null;
let flashUntil = 0;
/** @type {MediaStream | null} */
let stream = null;

/**
 * Menggambar pratinjau kamera (dicerminkan) di pojok kanan atas sebagai umpan balik posisi wajah.
 */
function drawPreview() {
  const w = 160;
  const h = 120;
  ctx.save();
  ctx.translate(canvas.width - 8, 8);
  ctx.scale(-1, 1);
  ctx.globalAlpha = 0.6;
  ctx.drawImage(video, 0, 0, w, h);
  ctx.restore();
}

/**
 * Menggambar meter volume mikrofon di kiri bawah: bar level, garis noise floor,
 * dan garis ambang tembak. Bar berkedip kuning saat tembakan terpicu.
 * @param {{level:number, floor:number, threshold:number}} a
 * @param {number} now
 */
function drawMicMeter(a, now) {
  const x = 12;
  const y = canvas.height - 52;
  const w = 200;
  const h = 10;
  const toX = (db) => x + (Math.min(0, Math.max(-80, db)) + 80) / 80 * w;

  ctx.fillStyle = "rgba(255,255,255,0.15)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = now < flashUntil ? "#ffe066" : "#4fd1ff";
  ctx.fillRect(x, y, toX(a.level) - x, h);
  ctx.fillStyle = "#888";
  ctx.fillRect(toX(a.floor), y - 3, 2, h + 6);
  ctx.fillStyle = "#ff5c5c";
  ctx.fillRect(toX(a.threshold), y - 3, 2, h + 6);
  ctx.fillStyle = "#e8ecff";
  ctx.font = "12px monospace";
  ctx.fillText(`Mic ${a.level.toFixed(0)} dB | ambang ${a.threshold.toFixed(0)} dB`, x, y - 6);
  const pitchTxt = a.pitchHz > 0 ? `${a.pitchHz.toFixed(0)} Hz` : "--";
  ctx.fillStyle = a.pitchHz >= CONFIG.pitch.highHz ? CONFIG.bomb.color : "#e8ecff";
  ctx.fillText(`Nada ${pitchTxt} | bom di >= ${CONFIG.pitch.highHz} Hz`, x, y + h + 16);
}

/**
 * Loop utama: deteksi hidung, deteksi volume dan nada, update state, gambar, tampilkan FPS.
 * @param {number} now
 */
function loop(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  let nose = null;
  if (running) {
    const t0 = performance.now();
    nose = getNosePosition(video, now);
    latencyEl.textContent = `Deteksi: ${(performance.now() - t0).toFixed(1)} ms`;
  }

  let shoot = false;
  let bomb = false;
  if (audio) {
    lastAudio = audio.update(now);
    shoot = lastAudio.fired;
    bomb = lastAudio.bombFired;
    if (shoot) flashUntil = now + 120;
  }

  updateGame(game, dt, { nose, shoot, bomb });
  drawGame(ctx, game);
  if (running) drawPreview();
  if (lastAudio) drawMicMeter(lastAudio, now);
  fpsEl.textContent = `FPS: ${fpsMeter.tick().toFixed(0)}`;
  requestAnimationFrame(loop);
}

/**
 * Alur mulai: izin kamera/mikrofon, mulai analisis audio, muat model, lalu sembunyikan overlay.
 * Dipanggil dari klik tombol karena izin media wajib berasal dari gestur pengguna.
 */
async function start() {
  startBtn.disabled = true;
  statusEl.textContent = "Meminta izin kamera dan mikrofon...";
  try {
    stream = await openMedia(video);
    audio = startAudioTriggers(stream);
    exitBtn.classList.remove("hidden");
    statusEl.textContent = "Memuat model deteksi wajah...";
    await initLandmarker();
    if (!stream) return; // tombol Keluar ditekan saat model masih dimuat
    running = true;
    overlay.classList.add("hidden");
  } catch (err) {
    statusEl.textContent = err.message;
    startBtn.disabled = false;
  }
}

/**
 * Keluar dari kamera: hentikan track kamera + mikrofon dan analisis audio,
 * lalu tampilkan lagi overlay agar pemain bisa klik Mulai untuk lanjut.
 */
function stopCamera() {
  running = false;
  audio?.stop();
  audio = null;
  lastAudio = null;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  video.srcObject = null;
  latencyEl.textContent = "Deteksi: -- ms";
  statusEl.textContent = "Kamera dimatikan. Klik Mulai untuk lanjut.";
  startBtn.disabled = false;
  exitBtn.classList.add("hidden");
  overlay.classList.remove("hidden");
}

startBtn.addEventListener("click", start);
exitBtn.addEventListener("click", stopCamera);

canvas.width = CONFIG.canvas.width;
canvas.height = CONFIG.canvas.height;
requestAnimationFrame(loop);
