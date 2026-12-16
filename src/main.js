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
const bombDownBtn = document.getElementById("bomb-down-btn");
const bombUpBtn = document.getElementById("bomb-up-btn");
const voiceModeBtns = document.querySelectorAll("[data-voice-mode]");

const portraitBlock = window.matchMedia("(orientation: portrait) and (pointer: coarse) and (max-width: 600px)");

const fpsMeter = new FpsMeter();
const game = createGame();
let lastTime = performance.now();
let running = false;
/** @type {ReturnType<typeof startAudioTriggers> | null} */
let audio = null;
let lastAudio = null;
let bombFlashUntil = 0;
/** @type {MediaStream | null} */
let stream = null;
/** @type {GameRecorder | null} */
let recorder = null;
let currentVoiceMode = CONFIG.defaultVoiceMode;

function syncModeButtonText() {
  const preset = CONFIG.voiceModes[currentVoiceMode] ?? CONFIG.voiceModes.male;
  if (modeBtn) {
    modeBtn.textContent = `🎙️ ${preset.label} (Boom ${CONFIG.bombTrigger.minDb} dB)`;
  }
}

function setVoiceMode(modeKey) {
  const preset = CONFIG.voiceModes[modeKey] ?? CONFIG.voiceModes.male;
  currentVoiceMode = modeKey in CONFIG.voiceModes ? modeKey : "male";
  CONFIG.shoot.minDb = preset.pewMinDb;
  CONFIG.bombTrigger.minDb = preset.boomMinDb;
  CONFIG.bombTrigger.minBassRatio = preset.boomBassRatio;
  CONFIG.pitch.minHz = preset.minPitchHz;
  CONFIG.pitch.maxHz = preset.maxPitchHz;
  audio?.setVoicePreset(preset);

  voiceModeBtns.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.voiceMode === currentVoiceMode);
  });
  syncModeButtonText();
}

function changeBombDb(deltaDb) {
  const minAllowed = CONFIG.shoot.minDb + 6;
  CONFIG.bombTrigger.minDb = Math.min(-4, Math.max(minAllowed, CONFIG.bombTrigger.minDb + deltaDb));
  audio?.adjustBombDb(deltaDb);
  syncModeButtonText();
}

voiceModeBtns.forEach((btn) => {
  btn.addEventListener("click", () => setVoiceMode(btn.dataset.voiceMode));
});

modeBtn?.addEventListener("click", () => {
  const nextMode = currentVoiceMode === "male" ? "female" : "male";
  setVoiceMode(nextMode);
});

bombDownBtn?.addEventListener("click", () => changeBombDb(-2));
bombUpBtn?.addEventListener("click", () => changeBombDb(2));

setVoiceMode(currentVoiceMode);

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
- Meter volume mikrofon 3 warna:
- - Biru (#4fd1ff): tidak bersuara (di bawah garis kuning)
- - Kuning (#ffe066): bersuara manusia biasa (melewati garis kuning -> zona "piw")
- - Merah (#ff3b3b): suara keras melewati garis merah / Boom meledak
 */
function drawMicMeter(a, now) {
  const x = 12;
  const y = canvas.height - 52;
  const w = 240;
  const h = 10;
  const toX = (db) => x + ((Math.min(0, Math.max(-80, db)) + 80) / 80) * w;

  ctx.fillStyle = "rgba(255,255,255,0.15)";
  ctx.fillRect(x, y, w, h);

  let barColor = "#4fd1ff"; // Biru: ga bersuara
  if (now < bombFlashUntil || a.inRedZone) {
    barColor = "#ff3b3b"; // Merah: suara keras / Boom
  } else if (a.inYellowZone) {
    barColor = "#ffe066"; // Kuning: bersuara manusia biasa
  }
  ctx.fillStyle = barColor;
  ctx.fillRect(x, y, toX(a.level) - x, h);

  // Garis batas Kuning (batas suara manusia biasa / "piw")
  ctx.fillStyle = "#ffe066";
  ctx.fillRect(toX(a.pewMinDb), y - 3, 2, h + 6);

  // Garis batas Merah (batas suara keras / "boom")
  ctx.fillStyle = "#ff3b3b";
  ctx.fillRect(toX(a.boomMinDb), y - 4, 3, h + 8);

  ctx.fillStyle = "#e8ecff";
  ctx.font = "12px monospace";
  ctx.fillText(`Mic ${a.level.toFixed(0)} dB | Piw ${a.pewMinDb} | Boom ${a.boomMinDb} dB`, x, y - 6);

  const modeLabel = CONFIG.voiceModes[currentVoiceMode]?.label ?? "Cowo";
  ctx.fillStyle = barColor;
  ctx.fillText(`Mode ${modeLabel} | Lafal: ${a.detectedSyllable}`, x, y + h + 16);
}

function drawBombCooldown(a, now) {
  const w = 270;
  const h = 16;
  const x = (canvas.width - w) / 2;
  const y = canvas.height - 34;
  const justBombed = now < bombFlashUntil;
  const ready = a.bombCooldownLeftMs <= 0;
  const progress = justBombed ? 1 : 1 - a.bombCooldownLeftMs / a.bombCooldownMs;

  ctx.save();
  ctx.fillStyle = "rgba(5,7,15,0.7)";
  ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
  ctx.fillStyle = "rgba(255,255,255,0.15)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = justBombed ? "#ff3b3b" : ready ? "#ff3b3b" : "#7a8099";
  ctx.fillRect(x, y, w * progress, h);
  if (ready || justBombed) {
    ctx.globalAlpha = justBombed ? 1 : 0.5 + 0.5 * Math.sin(now / 150);
    ctx.strokeStyle = "#ff3b3b";
    ctx.lineWidth = 3;
    ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);
    ctx.globalAlpha = 1;
  }

  const text = justBombed
    ? "💥 BOOM!! MELEDAK!"
    : ready
      ? `BOM SIAP: bilang "BOOM!" keras (>= ${a.boomMinDb} dB)`
      : `BOM ${(a.bombCooldownLeftMs / 1000).toFixed(1)} dtk`;
  ctx.textAlign = "center";
  ctx.font = "bold 13px monospace";
  ctx.lineJoin = "round";
  ctx.lineWidth = 4;
  ctx.strokeStyle = "rgba(5,7,15,0.9)";
  ctx.strokeText(text, canvas.width / 2, y - 8);
  ctx.fillStyle = justBombed || ready ? "#ff3b3b" : "#e8ecff";
  ctx.fillText(text, canvas.width / 2, y - 8);
  ctx.restore();
}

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
    if (bomb) bombFlashUntil = now + 450;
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

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

async function finishRecording() {
  if (!recorder) return;
  const blob = await recorder.stop();
  recBtn.classList.remove("recording");
  recBtn.textContent = "● Rekam";
  if (blob && blob.size > 0) downloadBlob(blob);
}

async function toggleRecording() {
  if (!recorder) return;
  if (recorder.recording) {
    await finishRecording();
  } else {
    recorder.start();
    recBtn.classList.add("recording");
  }
}

function releaseMedia() {
  audio?.stop();
  audio = null;
  lastAudio = null;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  video.srcObject = null;
}

async function start() {
  enterFullscreen(stage).then(lockLandscape);
  const audioCtx = createAudioContext();

  startBtn.disabled = true;
  statusEl.textContent = "Meminta izin kamera dan mikrofon...";
  try {
    stream = await openMedia(video);
    audio = startAudioTriggers(stream, {}, audioCtx);
    audio.setVoicePreset(CONFIG.voiceModes[currentVoiceMode]);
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
