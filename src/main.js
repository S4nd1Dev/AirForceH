import { CONFIG } from "./config.js";
import { FpsMeter } from "./fps.js";
import { openMedia } from "./capture.js";
import { initLandmarker, getNosePosition } from "./landmark.js";
import { createAudioContext, startAudioTriggers } from "./audio_fx.js";
import { createGame, updateGame, drawGame } from "./game.js";
import { GameRecorder, downloadBlob } from "./recorder.js";
import { createSfx, SFX_MODES } from "./sfx.js";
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
const sfxBtn = document.getElementById("sfx-btn");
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
/** @type {ReturnType<typeof createSfx> | null} */
let sfx = null;
let wasBombReady = true;
let currentVoiceMode = CONFIG.defaultVoiceMode;

function syncModeButtonText() {
  const preset = CONFIG.voiceModes[currentVoiceMode] ?? CONFIG.voiceModes.male;
  if (modeBtn) {
    modeBtn.textContent = `🎙️ ${preset.label} (Boom ≥ ${CONFIG.bombTrigger.minHz} Hz)`;
  }
}

function setVoiceMode(modeKey) {
  const preset = CONFIG.voiceModes[modeKey] ?? CONFIG.voiceModes.male;
  currentVoiceMode = modeKey in CONFIG.voiceModes ? modeKey : "male";
  if (audio) {
    audio.setVoicePreset(preset); // menulis ke CONFIG sekaligus mereset status detektor
  } else {
    CONFIG.shoot.minDb = preset.pewMinDb;
    CONFIG.bombTrigger.minHz = preset.boomMinHz;
    CONFIG.pitch.minHz = preset.minPitchHz;
    CONFIG.pitch.maxHz = preset.maxPitchHz;
  }

  voiceModeBtns.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.voiceMode === currentVoiceMode);
  });
  syncModeButtonText();
}

function changeBombHz(deltaHz) {
  if (audio) {
    audio.adjustBombHz(deltaHz); // satu-satunya tempat nilai digeser, supaya tidak dobel
  } else {
    const minAllowed = CONFIG.pitch.minHz + 60;
    const maxAllowed = CONFIG.pitch.maxHz - 20;
    CONFIG.bombTrigger.minHz = Math.min(maxAllowed, Math.max(minAllowed, CONFIG.bombTrigger.minHz + deltaHz));
  }
  syncModeButtonText();
}

voiceModeBtns.forEach((btn) => {
  btn.addEventListener("click", () => setVoiceMode(btn.dataset.voiceMode));
});

modeBtn?.addEventListener("click", () => {
  const nextMode = currentVoiceMode === "male" ? "female" : "male";
  setVoiceMode(nextMode);
});

bombDownBtn?.addEventListener("click", () => changeBombHz(-CONFIG.bombTrigger.adjustStepHz));
bombUpBtn?.addEventListener("click", () => changeBombHz(CONFIG.bombTrigger.adjustStepHz));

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
- Dua meter suara:
- - Bar volume: Biru (#4fd1ff) diam, Kuning (#ffe066) melewati garis kuning -> zona "piw"
- - Bar pitch: Kuning saat nada biasa, Merah (#ff3b3b) saat melewati garis merah pitch -> Bom
 */
function drawMicMeter(a, now) {
  const x = 12;
  const w = 240;
  const h = 8;
  const yVol = canvas.height - 66;
  const yPitch = yVol + h + 6;
  const toXDb = (db) => x + ((Math.min(0, Math.max(-80, db)) + 80) / 80) * w;
  const toXHz = (hz) =>
    x + (Math.min(1, Math.max(0, (hz - a.pitchMinHz) / (a.pitchMaxHz - a.pitchMinHz)))) * w;
  const flashing = now < bombFlashUntil;

  // Bar volume
  ctx.fillStyle = "rgba(255,255,255,0.15)";
  ctx.fillRect(x, yVol, w, h);
  ctx.fillStyle = a.inYellowZone ? "#ffe066" : "#4fd1ff";
  ctx.fillRect(x, yVol, toXDb(a.level) - x, h);
  ctx.fillStyle = "#ffe066"; // Garis Kuning (batas suara manusia biasa / "piw")
  ctx.fillRect(toXDb(a.pewMinDb), yVol - 3, 2, h + 6);

  // Bar pitch (kosong bila tidak ada suara manusia)
  ctx.fillStyle = "rgba(255,255,255,0.15)";
  ctx.fillRect(x, yPitch, w, h);
  const pitchColor = flashing || a.isHighPitch ? "#ff3b3b" : "#ffe066";
  if (a.pitchHz > 0) {
    ctx.fillStyle = pitchColor;
    ctx.fillRect(x, yPitch, toXHz(a.pitchHz) - x, h);
  }
  ctx.fillStyle = "#ff3b3b"; // Garis Merah pitch (batas nada tinggi / Bom)
  ctx.fillRect(toXHz(a.boomMinHz), yPitch - 4, 3, h + 8);

  ctx.fillStyle = "#e8ecff";
  ctx.font = "12px monospace";
  const pitchText = a.pitchHz > 0 ? `${a.pitchHz.toFixed(0)} Hz` : "-- Hz";
  ctx.fillText(
    `Mic ${a.level.toFixed(0)} dB | Nada ${pitchText} | Boom ≥ ${a.boomMinHz} Hz`,
    x,
    yVol - 6,
  );

  const modeLabel = CONFIG.voiceModes[currentVoiceMode]?.label ?? "Cowo";
  ctx.fillStyle = flashing || a.isHighPitch ? "#ff3b3b" : a.inYellowZone ? "#ffe066" : "#4fd1ff";
  ctx.fillText(`Mode ${modeLabel} | Lafal: ${a.detectedSyllable}`, x, yPitch + h + 16);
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
      ? `BOM SIAP: tahan nada tinggi (>= ${a.boomMinHz} Hz)`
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
    // Selama suara efek berbunyi di speaker, pemicu suara diabaikan (lihat sfx.js).
    lastAudio = audio.update(now, sfx ? now < sfx.guardUntil : false);
    shoot = lastAudio.fired;
    bomb = lastAudio.bombFired;
    if (bomb) bombFlashUntil = now + 450;
    // Lonceng saat cooldown bom selesai (bukan di awal permainan, ketika bom memang sudah siap).
    const bombReady = lastAudio.bombCooldownLeftMs <= 0;
    if (bombReady && !wasBombReady && running) sfx?.play("bombReady");
    wasBombReady = bombReady;
  }

  if (running && !portraitBlock.matches) updateGame(game, dt, { nose, shoot, bomb });
  playGameEvents();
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
 * Memutar suara efek untuk semua kejadian game sejak frame sebelumnya, lalu mengosongkan antrean.
 * Antrean selalu dikosongkan walau suara belum aktif, supaya tidak menumpuk.
 */
function playGameEvents() {
  for (const ev of game.events) sfx?.play(ev.type, ev);
  game.events.length = 0;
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
  sfx?.stop(); // harus sebelum AudioContext ditutup oleh audio.stop()
  sfx = null;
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
    sfx = createSfx(audioCtx, stream);
    sfx.setMode(sfxMode);
    wasBombReady = true;
    // Rekaman memakai stream campuran (mikrofon + suara efek), bukan stream mikrofon mentah.
    recorder = GameRecorder.isSupported() ? new GameRecorder(canvas, sfx.recordStream) : null;
    exitBtn.classList.remove("hidden");
    statusEl.textContent = "Memuat model deteksi wajah...";
    await initLandmarker();
    if (!stream) return;
    Object.assign(game, createGame(game.highScore));
    running = true;
    overlay.classList.add("hidden");
    recBtn.classList.toggle("hidden", !recorder);
    sfx.play("start");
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

const SFX_MODE_LABEL = {
  speaker: "🔊 Efek: Speaker",
  headset: "🎧 Efek: Headset",
  senyap: "🔇 Efek: Senyap",
};
const SFX_MODE_HINT = {
  speaker: "Suara efek lewat speaker. Pemicu suara dijeda sesaat saat efek berbunyi agar tidak memicu sendiri.",
  headset: "Pakai headset: suara efek tidak terdengar mikrofon, jadi pemicu suara tidak dijeda.",
  senyap: "Speaker dimatikan. Rekaman video tetap berisi suara efek.",
};

/**
 * Membaca mode suara efek yang tersimpan; bawaan "speaker".
 * @returns {string}
 */
function loadSfxMode() {
  try {
    const saved = localStorage.getItem("nosedive-sfx-mode");
    return SFX_MODES.includes(saved) ? saved : "speaker";
  } catch {
    return "speaker"; // penyimpanan diblokir (mis. mode privat)
  }
}

let sfxMode = loadSfxMode();

/** Menyesuaikan teks tombol suara efek dengan mode sekarang. */
function syncSfxButton() {
  sfxBtn.textContent = SFX_MODE_LABEL[sfxMode];
  sfxBtn.title = SFX_MODE_HINT[sfxMode];
}

sfxBtn.addEventListener("click", () => {
  sfxMode = SFX_MODES[(SFX_MODES.indexOf(sfxMode) + 1) % SFX_MODES.length];
  sfx?.setMode(sfxMode);
  try {
    localStorage.setItem("nosedive-sfx-mode", sfxMode);
  } catch {
    // Abaikan: pilihan hanya tidak diingat setelah halaman dimuat ulang.
  }
  syncSfxButton();
});
syncSfxButton();

canvas.width = CONFIG.canvas.width;
canvas.height = CONFIG.canvas.height;
requestAnimationFrame(loop);