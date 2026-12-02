/**
 * Modul game: state pesawat, peluru, musuh, bom, skor.
 * Tahap ini: pesawat mengikuti hidung. Peluru, musuh, dan bom menyusul.
 */

/**
 * Membuat state awal permainan.
 * @returns {{player:{x:number,y:number}, faceDetected:boolean, bullets:Array, enemies:Array, score:number}}
 */
export function createGame() {
  return { player: { x: 0.5, y: 0.8 }, faceDetected: false, bullets: [], enemies: [], score: 0 };
}

/**
 * Memperbarui state game satu frame.
 * Posisi pesawat langsung mengikuti hidung (smoothing sudah dilakukan di landmark.js,
 * jadi tidak di-smooth lagi di sini agar latensi kecil).
 * @param {object} game
 * @param {number} dt detik sejak frame sebelumnya
 * @param {{nose: {x:number,y:number} | null}} input
 */
export function updateGame(game, dt, input) {
  const nose = input?.nose ?? null;
  game.faceDetected = nose !== null;
  if (nose) {
    game.player.x = nose.x;
    game.player.y = nose.y;
  }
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
  drawShip(ctx, game.player);

  if (!game.faceDetected) {
    ctx.fillStyle = "#ffb4b4";
    ctx.font = "18px monospace";
    ctx.fillText("Wajah tidak terdeteksi", 20, ctx.canvas.height - 20);
  }
}