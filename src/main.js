import { CONFIG } from "./config.js";
import { FpsMeter } from "./fps.js";
import { createGame, updateGame, drawGame } from "./game.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const fpsEl = document.getElementById("fps");
const overlay = document.getElementById("overlay");
const startBtn = document.getElementById("start-btn");

const fpsMeter = new FpsMeter();
const game = createGame();
let lastTime = performance.now();

/**
 * Loop utama: update state, gambar, tampilkan FPS.
 * @param {number} now
 */
function loop(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;
  updateGame(game, dt);
  drawGame(ctx, game);
  fpsEl.textContent = `FPS: ${fpsMeter.tick().toFixed(0)}`;
  requestAnimationFrame(loop);
}

startBtn.addEventListener("click", () => {
  overlay.classList.add("hidden");
  // Tahap 2: openMedia() dipanggil di sini setelah klik (syarat izin kamera/mic).
});

canvas.width = CONFIG.canvas.width;
canvas.height = CONFIG.canvas.height;
requestAnimationFrame(loop);
