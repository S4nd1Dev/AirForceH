import { CONFIG } from "./config.js";
import { FpsMeter } from "./fps.js";
import { openMedia } from "./capture.js";
import { initLandmarker, getNosePosition } from "./landmark.js";
import { createAudioContext, startAudioTriggers } from "./audio_fx.js";
import { createGame, updateGame, drawGame } from "./game.js";
import { GameRecorder, downloadBlob } from "./recorder.js";
import {
  canLockOrientation,
  enterFullscreen,
  isFullscreen,
  isFullscreenSupported,
  lockLandscape,
  onFullscreenChange,
  toggleFullscreen,
} from "./fullscreen.js";

const stage = document.getElementById("stage");
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const video = document.getElementById("cam");
const fpsEl = document.getElementById("fps");
const latencyEl = document.getElementById("latency");
const overlay = document.getElementById("overlay");
const startBtn = document.getElementById("start-btn");
const statusEl = document.getElementById("status");
const exitBtn = document.getElementById("exit-btn");
const recBtn = document.getElementById("rec-btn");
const fsBtn = document.getElementById("fs-btn");
const rotateBtn = document.getElementById("rotate-btn");
const modeBtn = document.getElementById("mode-btn");
const voiceModeBtns = document.querySelectorAll("[data-voice-mode]");

/** Sama dengan aturan yang menampilkan pesan "putar ke landscape" di style.css. */
const portraitBlock = window.matchMedia("(orientation: portrait) and (pointer: coarse) and (max-width: 600px)");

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
/** @type {GameRecorder | null} */
let recorder = null;
let currentVoiceMode = CONFIG.defaultVoiceMode;

/**
- Mengubah mode suara aktif ("male" atau "female") beserta batas frekuensinya.
- @param {"male" | "female"} modeKey
 */
function setVoiceMode(modeKey) {
  const preset = CONFIG.voiceModes[modeKey] ?? CONFIG.voiceModes.male;
  currentVoiceMode = modeKey in CONFIG.voiceModes ? modeKey : "male";
  CONFIG.pitch.highHz = preset.highHz;
  audio?.setHighHz(preset.highHz);

  voiceModeBtns.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.voiceMode === currentVoiceMode);
  });
  if (modeBtn) {
    modeBtn.textContent = `🎙️ Mode: ${preset.label} (${preset.highHz} Hz)`;
  }
}

voiceModeBtns.forEach((btn) => {
  btn.addEventListener("click", () => setVoiceMode(btn.dataset.voiceMode));
});

modeBtn?.addEventListener("click", () => {
  const nextMode = currentVoiceMode === "male" ? "female" : "male";
  setVoiceMode(nextMode);
});

setVoiceMode(currentVoiceMode);

/**
- Menggambar pratinjau kamera (dicerminkan) di pojok kanan atas sebagai umpan balik posisi wajah.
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
- Menggambar meter volume mikrofon di kiri bawah: bar level, garis noise floor,
- dan garis ambang tembak. Bar berkedip kuning saat tembakan terpicu.
- @param {{level:number, floor:number, threshold:number, pitchHz:number}} a
- @param {number} now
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
  const modeLabel = CONFIG.voiceModes[currentVoiceMode]?.label ?? "Cowo";
  ctx.fillStyle = a.pitchHz >= CONFIG.pitch.highHz ? CONFIG.bomb.color : "#e8ecff";
  ctx.fillText(`Nada ${pitchTxt} | ${modeLabel} >= ${CONFIG.pitch.highHz} Hz`, x, y + h + 16);
}

/**
- Menggambar indikator cooldown bom di tengah bawah: bar yang terisi seiring waktu.
- @param {{bombCooldownMs:number, bombCooldownLeftMs:number}} a
- @param {number} now
 */
function drawBombCooldown(a, now) {
  const w = 260;
  const h = 16;
  const x = (canvas.width - w) / 2;
  const y = canvas.height - 34;
  const ready = a.bombCooldownLeftMs <= 0;
  const progress = 1 - a.bombCooldownLeftMs / a.bombCooldownMs;

  ctx.save();
  ctx.fillStyle = "rgba(5,7,15,0.7)";
  ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
  ctx.fillStyle = "rgba(255,255,255,0.15)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = ready ? CONFIG.bomb.color : "#7a8099";
  ctx.fillRect(x, y, w * progress, h);
  if (ready) {
    ctx.globalAlpha = 0.5 + 0.5 * Math.sin(now / 150);
    ctx.strokeStyle = CONFIG.bomb.color;
    ctx.lineWidth = 3;
    ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);
    ctx.globalAlpha = 1;
  }

  const text = ready
    ? `BOM SIAP: nada >= ${CONFIG.pitch.highHz} Hz`
    : `BOM ${(a.bombCooldownLeftMs / 1000).toFixed(1)} dtk`;
  ctx.textAlign = "center";
  ctx.font = "bold 13px monospace";
  ctx.lineJoin = "round";
  ctx.lineWidth = 4;
  ctx.strokeStyle = "rgba(5,7,15,0.9)";
  ctx.strokeText(text, canvas.width / 2, y - 8);
  ctx.fillStyle = ready ? CONFIG.bomb.color : "#e8ecff";
  ctx.fillText(text, canvas.width / 2, y - 8);
  ctx.restore();
}

/**
- Loop utama: deteksi hidung, deteksi volume dan nada, update state, gambar, tampilkan FPS.
- @param {number} now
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

  if (running && !portraitBlock.matches) updateGame(game, dt, { nose, shoot, bomb });
  drawGame(ctx, game);
  if (running) drawPreview();
  if (lastAudio) {
    drawMicMeter(lastAudio, now);
    drawBombCooldown(lastAudio, now);
  }
  fpsEl.textContent = `FPS: ${fpsMeter.tick().toFixed(0)}`;
  if (recorder?.recording) recBtn.textContent = `■ Berhenti ${formatTime(recorder.elapsedSec)}`;
  requestAnimationFrame(loop);
}

/**
- Memformat detik menjadi mm:ss.
- @param {number} sec
- @returns {string}
 */
function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
- Menghentikan rekaman yang sedang berjalan lalu mengunduh hasilnya sebagai file.
- @returns {Promise<void>}
 */
async function finishRecording() {
  if (!recorder) return;
  const blob = await recorder.stop();
  recBtn.classList.remove("recording");
  recBtn.textContent = "● Rekam";
  if (blob && blob.size > 0) downloadBlob(blob);
}

/**
- Tombol Rekam/Berhenti: mulai merekam, atau berhenti lalu mengunduh videonya.
- @returns {Promise<void>}
 */
async function toggleRecording() {
  if (!recorder) return;
  if (recorder.recording) {
    await finishRecording();
  } else {
    recorder.start();
    recBtn.classList.add("recording");
  }
}

/**
- Melepas semua sumber media: analisis audio (beserta AudioContext-nya), track kamera + mikrofon,
- dan elemen video. Aman dipanggil berulang.
 */
function releaseMedia() {
  audio?.stop();
  audio = null;
  lastAudio = null;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  video.srcObject = null;
}

/**
- Alur mulai: izin kamera/mikrofon, mulai analisis audio, muat model, lalu sembunyikan overlay.
- Dipanggil dari klik tombol karena izin media wajib berasal dari gestur pengguna.
 */
async function start() {
  enterFullscreen(stage).then(lockLandscape);
  const audioCtx = createAudioContext();

  startBtn.disabled = true;
  statusEl.textContent = "Meminta izin kamera dan mikrofon...";
  try {
    stream = await openMedia(video);
    audio = startAudioTriggers(stream, {}, audioCtx);
    audio.setHighHz(CONFIG.pitch.highHz);
    recorder = GameRecorder.isSupported() ? new GameRecorder(canvas, stream) : null;
    exitBtn.classList.remove("hidden");
    statusEl.textContent = "Memuat model deteksi wajah...";
    await initLandmarker();
    if (!stream) return;
    Object.assign(game, createGame(game.highScore));
    running = true;
    overlay.classList.add("hidden");
    recBtn.classList.toggle("hidden", !recorder);
  } catch (err) {
    if (!audio) audioCtx.close().catch(() => {});
    releaseMedia();
    recorder = null;
    exitBtn.classList.add("hidden");
    statusEl.textContent = err.message;
    startBtn.disabled = false;
  }
}

/**
- Keluar dari kamera: simpan rekaman yang masih berjalan (jika ada), hentikan track
- kamera + mikrofon dan analisis audio, lalu tampilkan lagi overlay agar pemain bisa klik Mulai.
- @returns {Promise<void>}
 */
async function stopCamera() {
  if (recorder?.recording) await finishRecording();
  recorder = null;
  recBtn.classList.add("hidden");
  running = false;
  releaseMedia();
  latencyEl.textContent = "Deteksi: -- ms";
  statusEl.textContent = "Kamera dimatikan. Klik Mulai untuk lanjut.";
  startBtn.disabled = false;
  exitBtn.classList.add("hidden");
  overlay.classList.remove("hidden");
}

startBtn.addEventListener("click", start);
exitBtn.addEventListener("click", stopCamera);
recBtn.addEventListener("click", toggleRecording);

/** Menyesuaikan teks tombol layar penuh dengan status sekarang. */
function syncFullscreenButton() {
  fsBtn.textContent = isFullscreen() ? "✕ Keluar layar penuh" : "⛶ Layar penuh";
}

if (isFullscreenSupported(stage)) {
  fsBtn.addEventListener("click", () => toggleFullscreen(stage));
  onFullscreenChange(syncFullscreenButton);
  window.addEventListener("keydown", (e) => {
    if (e.key.toLowerCase() === "f" && !e.ctrlKey && !e.metaKey && !e.altKey) toggleFullscreen(stage);
  });
} else {
  fsBtn.classList.add("hidden");
}

if (canLockOrientation()) {
  rotateBtn.addEventListener("click", () => enterFullscreen(stage).then(lockLandscape));
} else {
  rotateBtn.classList.add("hidden");
}

canvas.width = CONFIG.canvas.width;
canvas.height = CONFIG.canvas.height;
requestAnimationFrame(loop);
