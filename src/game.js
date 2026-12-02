/**
 * Modul game: state pesawat, peluru, musuh, bom, skor.
 * TODO (tahap 5).
 */

/**
 * Membuat state awal permainan.
 * @returns {object}
 */
export function createGame() {
  return { player: { x: 0.5, y: 0.8 }, bullets: [], enemies: [], score: 0 };
}

/**
 * Memperbarui state game satu frame.
 * @param {object} game
 * @param {number} dt detik sejak frame sebelumnya
 */
export function updateGame(game, dt) {}

/**
 * Menggambar game ke canvas.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} game
 */
export function drawGame(ctx, game) {
  ctx.fillStyle = "#05070f";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = "#4fd1ff";
  ctx.font = "20px monospace";
  ctx.fillText("NoseDive Ace: skeleton", 20, 60);
}
