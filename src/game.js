import { CONFIG } from "./config.js";

/**
 * Modul game: state pesawat, peluru, musuh, bom, skor.
 * Pesawat mengikuti hidung, menembak saat suara keras terdeteksi, dan membom saat nada tinggi terdeteksi.
 * Musuh menyusul.
 */

/**
 * Membuat state awal permainan.
 * @returns {{player:{x:number,y:number}, faceDetected:boolean, bullets:Array, enemies:Array, score:number}}
 */
export function createGame() {
  return { player: { x: 0.5, y: 0.8 }, faceDetected: false, bullets: [], bombs: [], enemies: [], score: 0 };
}

/**
 * Menembakkan satu peluru dari moncong pesawat.
 * @param {object} game
 */
export function fireBullet(game) {
  game.bullets.push({ x: game.player.x, y: game.player.y - 0.04 });
}

/**
 * Meledakkan bom: gelombang kejut melebar dari posisi pesawat dan menghancurkan musuh di dalam radiusnya.
 * @param {object} game
 */
export function fireBomb(game) {
  game.bombs.push({ x: game.player.x, y: game.player.y, age: 0 });
}

/**
 * Memperbarui state game satu frame.
 * Posisi pesawat langsung mengikuti hidung (smoothing sudah dilakukan di landmark.js,
 * jadi tidak di-smooth lagi di sini agar latensi kecil).
 * @param {object} game
 * @param {number} dt detik sejak frame sebelumnya
 * @param {{nose: {x:number,y:number} | null, shoot?: boolean, bomb?: boolean}} input
 */
export function updateGame(game, dt, input) {
  const nose = input?.nose ?? null;
  game.faceDetected = nose !== null;
  if (nose) {
    game.player.x = nose.x;
    game.player.y = nose.y;
  }

  if (input?.shoot) fireBullet(game);
  if (input?.bomb) fireBomb(game);

  // Perbesar gelombang bom; musuh (jika ada) yang tersapu dihancurkan.
  const aspect = CONFIG.canvas.width / CONFIG.canvas.height;
  for (const bm of game.bombs) {
    bm.age += dt;
    const r = CONFIG.bomb.maxRadius * Math.min(1, bm.age / CONFIG.bomb.duration);
    game.enemies = game.enemies.filter((e) => {
      const dist = Math.hypot((e.x - bm.x) * aspect, e.y - bm.y);
      if (dist <= r) game.score += 1;
      return dist > r;
    });
  }
  game.bombs = game.bombs.filter((bm) => bm.age < CONFIG.bomb.duration);

  // Gerakkan peluru ke atas dan buang yang sudah keluar layar.
  const dy = CONFIG.bullet.speed * dt;
  for (const b of game.bullets) b.y -= dy;
  game.bullets = game.bullets.filter((b) => b.y > -0.05);
}

/**
 * Menggambar semua peluru.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<{x:number,y:number}>} bullets
 */
function drawBullets(ctx, bullets) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.fillStyle = CONFIG.bullet.color;
  for (const b of bullets) {
    ctx.beginPath();
    ctx.arc(b.x * w, b.y * h, CONFIG.bullet.radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Menggambar gelombang kejut bom (cincin melebar yang memudar).
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<{x:number,y:number,age:number}>} bombs
 */
function drawBombs(ctx, bombs) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  for (const bm of bombs) {
    const t = Math.min(1, bm.age / CONFIG.bomb.duration);
    ctx.globalAlpha = 1 - t;
    ctx.strokeStyle = CONFIG.bomb.color;
    ctx.lineWidth = 6 * (1 - t) + 2;
    ctx.beginPath();
    ctx.arc(bm.x * w, bm.y * h, CONFIG.bomb.maxRadius * w * t, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.25 * (1 - t);
    ctx.fillStyle = CONFIG.bomb.color;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/**
 * Menggambar pesawat sederhana (segitiga) di posisi pemain.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number,y:number}} player
 */
function drawShip(ctx, player) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const cx = player.x * w;
  const cy = player.y * h;
  ctx.fillStyle = "#4fd1ff";
  ctx.beginPath();
  ctx.moveTo(cx, cy - 22);
  ctx.lineTo(cx - 16, cy + 16);
  ctx.lineTo(cx, cy + 8);
  ctx.lineTo(cx + 16, cy + 16);
  ctx.closePath();
  ctx.fill();
}

/**
 * Menggambar game ke canvas.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} game
 */
export function drawGame(ctx, game) {
  ctx.fillStyle = "#05070f";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  drawBullets(ctx, game.bullets);
  drawBombs(ctx, game.bombs);
  drawShip(ctx, game.player);

  if (!game.faceDetected) {
    ctx.fillStyle = "#ffb4b4";
    ctx.font = "18px monospace";
    ctx.fillText("Wajah tidak terdeteksi", 20, ctx.canvas.height - 20);
  }
}
