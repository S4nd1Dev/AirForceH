import { CONFIG } from "./config.js";
import { FpsMeter } from "./fps.js";
import { openMedia } from "./capture.js";
import { initLandmarker, getNosePosition } from "./landmark.js";
import { createGame, updateGame, drawGame } from "./game.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const video = document.getElementById("cam");
const fpsEl = document.getElementById("fps");
const latencyEl = document.getElementById("latency");
const overlay = document.getElementById("overlay");
const startBtn = document.getElementById("start-btn");
const statusEl = document.getElementById("status");

const fpsMeter = new FpsMeter();
const game = createGame();
let lastTime = performance.now();
let running = false;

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
 * Loop utama: deteksi hidung, update state, gambar, tampilkan FPS.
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

  updateGame(game, dt, { nose });
  drawGame(ctx, game);
  if (running) drawPreview();
  fpsEl.textContent = `FPS: ${fpsMeter.tick().toFixed(0)}`;
  requestAnimationFrame(loop);
}

/**
 * Alur mulai: izin kamera/mikrofon, muat model, lalu sembunyikan overlay.
 * Dipanggil dari klik tombol karena izin media wajib berasal dari gestur pengguna.
 */
async function start() {
  startBtn.disabled = true;
  statusEl.textContent = "Meminta izin kamera dan mikrofon...";
  try {
    await openMedia(video);
    statusEl.textContent = "Memuat model deteksi wajah...";
    await initLandmarker();
    running = true;
    overlay.classList.add("hidden");
  } catch (err) {
    statusEl.textContent = err.message;
    startBtn.disabled = false;
  }
}

startBtn.addEventListener("click", start);

canvas.width = CONFIG.canvas.width;
canvas.height = CONFIG.canvas.height;
requestAnimationFrame(loop);