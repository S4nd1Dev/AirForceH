import { CONFIG } from "./config.js";

/**
 * Modul game: state pesawat, peluru, musuh, bom, skor, nyawa.
 * Pesawat mengikuti hidung, menembak saat suara keras terdeteksi, dan membom saat nada tinggi terdeteksi.
 *
 * Koordinat semua objek ternormalisasi (0..1). Untuk jarak, selisih x dikalikan rasio aspek
 * sehingga semua perhitungan tabrakan berada dalam satuan "tinggi layar".
 */

const ASPECT = CONFIG.canvas.width / CONFIG.canvas.height;
const BULLET_R = CONFIG.bullet.radius / CONFIG.canvas.height; // radius peluru (piksel) ke satuan tinggi layar
const BLAST_SEC = 0.35; // durasi efek ledakan kecil
const MAX_DT = 0.05; // batas dt agar tab yang sempat di-background tidak membuat objek melompat

/**
 * Interpolasi linear.
 * @param {number} a
 * @param {number} b
 * @param {number} t 0..1
 * @returns {number}
 */
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Jarak dua objek dalam satuan tinggi layar (dengan koreksi rasio aspek).
 * @param {{x:number,y:number}} a
 * @param {{x:number,y:number}} b
 * @returns {number}
 */
function dist(a, b) {
  return Math.hypot((a.x - b.x) * ASPECT, a.y - b.y);
}

/**
 * Membuat state awal permainan.
 * @param {number} [highScore=0] rekor yang dipertahankan antar-ronde
 * @returns {object}
 */
export function createGame(highScore = 0) {
  return {
    phase: "playing", // "playing" | "gameover"
    time: 0, // detik sejak ronde dimulai
    overAt: 0, // waktu game over terjadi
    player: { x: 0.5, y: 0.8, invulnerable: 0 },
    faceDetected: false,
    lives: CONFIG.player.lives,
    score: 0,
    highScore,
    spawnTimer: CONFIG.enemy.firstSpawnDelay,
    bullets: [],
    bombs: [],
    enemies: [],
    blasts: [], // efek ledakan kecil saat musuh/pesawat hancur
  };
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
 * Tingkat kesulitan 0..1 yang naik linear seiring waktu bermain.
 * @param {object} game
 * @returns {number}
 */
function difficulty(game) {
  return Math.min(1, game.time / CONFIG.enemy.rampSeconds);
}

/**
 * Memunculkan satu musuh di tepi atas pada posisi x acak.
 * Peluang musuh heavy ikut naik bersama kesulitan.
 * @param {object} game
 */
function spawnEnemy(game) {
  const cfg = CONFIG.enemy;
  const d = difficulty(game);
  const def = Math.random() < lerp(0, cfg.heavyChance, d) ? cfg.heavy : cfg.basic;
  const margin = 0.1;
  const baseX = margin + Math.random() * (1 - 2 * margin);
  game.enemies.push({
    def,
    hp: def.hp,
    baseX,
    x: baseX,
    y: -def.radius,
    speed: lerp(cfg.speedStart, cfg.speedEnd, d) * def.speedMul,
    phase: Math.random() * Math.PI * 2,
    age: 0,
    flash: 0, // sisa waktu kilatan putih saat terkena peluru
    dead: false,
  });
}

/**
 * Menghitung mundur pemunculan musuh; jarak antar-musuh mengecil seiring kesulitan.
 * @param {object} game
 * @param {number} dt
 */
function updateSpawner(game, dt) {
  game.spawnTimer -= dt;
  if (game.spawnTimer <= 0) {
    spawnEnemy(game);
    game.spawnTimer += lerp(CONFIG.enemy.startInterval, CONFIG.enemy.minInterval, difficulty(game));
  }
}

/**
 * Menggerakkan musuh turun sambil bergoyang; musuh yang lolos lewat bawah layar dibuang tanpa penalti.
 * @param {object} game
 * @param {number} dt
 */
function updateEnemies(game, dt) {
  for (const e of game.enemies) {
    e.age += dt;
    e.y += e.speed * dt;
    e.x = e.baseX + Math.sin(e.age * CONFIG.enemy.swayFreq + e.phase) * CONFIG.enemy.swayAmp;
    e.flash = Math.max(0, e.flash - dt);
    if (e.y - e.def.radius > 1) e.dead = true;
  }
}

/**
 * Menghancurkan musuh: tandai mati, tambah skor (opsional), dan buat efek ledakan.
 * @param {object} game
 * @param {object} e
 * @param {boolean} [scored=true] false bila musuh hancur karena menabrak pemain
 */
function destroyEnemy(game, e, scored = true) {
  if (e.dead) return;
  e.dead = true;
  if (scored) {
    game.score += e.def.points;
    game.highScore = Math.max(game.highScore, game.score);
  }
  game.blasts.push({ x: e.x, y: e.y, age: 0, size: e.def.radius * 2.2, color: e.def.color });
}

/**
 * Mengurangi HP musuh satu poin akibat peluru; hancur jika HP habis.
 * @param {object} game
 * @param {object} e
 */
function damageEnemy(game, e) {
  e.hp -= 1;
  e.flash = 0.08;
  if (e.hp <= 0) destroyEnemy(game, e);
}

/**
 * Menggerakkan peluru ke atas lalu memeriksa tabrakannya dengan musuh.
 * Satu peluru hanya mengenai satu musuh.
 * @param {object} game
 * @param {number} dt
 */
function updateBullets(game, dt) {
  const dy = CONFIG.bullet.speed * dt;
  for (const b of game.bullets) b.y -= dy;

  for (const b of game.bullets) {
    for (const e of game.enemies) {
      if (e.dead) continue;
      if (dist(b, e) <= e.def.radius + BULLET_R) {
        b.dead = true;
        damageEnemy(game, e);
        break;
      }
    }
  }
  game.bullets = game.bullets.filter((b) => !b.dead && b.y > -0.05);
}

/**
 * Memperbesar gelombang bom dan menghancurkan semua musuh yang tersapu (tidak peduli HP).
 * Radius hit disamakan dengan radius gambar (maxRadius dihitung relatif lebar layar).
 * @param {object} game
 * @param {number} dt
 */
function updateBombs(game, dt) {
  for (const bm of game.bombs) {
    bm.age += dt;
    const r = CONFIG.bomb.maxRadius * ASPECT * Math.min(1, bm.age / CONFIG.bomb.duration);
    for (const e of game.enemies) {
      if (!e.dead && dist(e, bm) <= r + e.def.radius) destroyEnemy(game, e);
    }
  }
  game.bombs = game.bombs.filter((bm) => bm.age < CONFIG.bomb.duration);
}

/**
 * Mengurangi satu nyawa, memberi masa kedap, dan memicu game over bila nyawa habis.
 * @param {object} game
 */
function loseLife(game) {
  game.lives -= 1;
  game.player.invulnerable = CONFIG.player.invulnerableSec;
  game.blasts.push({ x: game.player.x, y: game.player.y, age: 0, size: 0.1, color: "#4fd1ff" });
  if (game.lives <= 0) {
    game.phase = "gameover";
    game.overAt = game.time;
  }
}

/**
 * Memeriksa tabrakan musuh dengan pesawat. Dilewati selama masa kedap.
 * Musuh yang menabrak ikut hancur (tanpa poin).
 * @param {object} game
 */
function updatePlayerHits(game) {
  if (game.player.invulnerable > 0) return;
  for (const e of game.enemies) {
    if (e.dead) continue;
    if (dist(e, game.player) <= e.def.radius + CONFIG.player.hitRadius) {
      destroyEnemy(game, e, false);
      loseLife(game);
      return;
    }
  }
}

/**
 * Menua efek ledakan dan membuang yang sudah selesai.
 * @param {object} game
 * @param {number} dt
 */
function updateBlasts(game, dt) {
  for (const b of game.blasts) b.age += dt;
  game.blasts = game.blasts.filter((b) => b.age < BLAST_SEC);
}

/**
 * Memperbarui state game satu frame.
 * Posisi pesawat langsung mengikuti hidung (smoothing sudah dilakukan di landmark.js,
 * jadi tidak di-smooth lagi di sini agar latensi kecil).
 * Saat game over, suara keras (input.shoot) me-restart permainan setelah jeda singkat.
 * @param {object} game
 * @param {number} dt detik sejak frame sebelumnya
 * @param {{nose: {x:number,y:number} | null, shoot?: boolean, bomb?: boolean}} input
 */
export function updateGame(game, dt, input) {
  const step = Math.min(dt, MAX_DT);
  game.time += step;
  const nose = input?.nose ?? null;
  game.faceDetected = nose !== null;
  updateBlasts(game, step);

  if (game.phase === "gameover") {
    if (input?.shoot && game.time - game.overAt >= CONFIG.player.restartDelaySec) {
      Object.assign(game, createGame(game.highScore));
    }
    return;
  }

  if (nose) {
    game.player.x = nose.x;
    game.player.y = nose.y;
  }
  game.player.invulnerable = Math.max(0, game.player.invulnerable - step);

  if (input?.shoot) fireBullet(game);
  if (input?.bomb) fireBomb(game);

  updateSpawner(game, step);
  updateEnemies(game, step);
  updateBullets(game, step);
  updateBombs(game, step);
  updatePlayerHits(game);
  game.enemies = game.enemies.filter((e) => !e.dead);
}

/**
 * Membuat path poligon beraturan.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx
 * @param {number} cy
 * @param {number} r
 * @param {number} sides
 * @param {number} rot sudut awal (radian)
 */
function polygon(ctx, cx, cy, r, sides, rot) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rot + (i * 2 * Math.PI) / sides;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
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
 * Menggambar musuh. Musuh heavy memudar mengikuti sisa HP, dan berkilat putih saat terkena peluru.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<object>} enemies
 */
function drawEnemies(ctx, enemies) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  for (const e of enemies) {
    polygon(ctx, e.x * w, e.y * h, e.def.radius * h, e.def.sides, Math.PI / 2);
    ctx.globalAlpha = 0.45 + 0.55 * (e.hp / e.def.hp);
    ctx.fillStyle = e.flash > 0 ? "#ffffff" : e.def.color;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "rgba(255,255,255,0.6)";
    ctx.lineWidth = 2;
    ctx.stroke();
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
 * Menggambar efek ledakan kecil (cincin yang melebar dan memudar).
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<{x:number,y:number,age:number,size:number,color:string}>} blasts
 */
function drawBlasts(ctx, blasts) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  for (const b of blasts) {
    const t = b.age / BLAST_SEC;
    ctx.globalAlpha = 1 - t;
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(b.x * w, b.y * h, b.size * h * (0.5 + t), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/**
 * Menggambar pesawat sederhana (segitiga). Berkedip selama masa kedap.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number,y:number,invulnerable:number}} player
 * @param {number} time waktu game, untuk irama kedipan
 */
function drawShip(ctx, player, time) {
  if (player.invulnerable > 0 && Math.floor(time * 10) % 2 === 0) return;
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
 * Menggambar skor, rekor, dan nyawa di tengah atas layar.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} game
 */
function drawHud(ctx, game) {
  const cx = ctx.canvas.width / 2;
  ctx.save();
  ctx.textAlign = "center";
  ctx.fillStyle = "#e8ecff";
  ctx.font = "bold 24px monospace";
  ctx.fillText(`SKOR ${game.score}`, cx, 32);
  ctx.font = "12px monospace";
  ctx.fillStyle = "#9aa3c7";
  ctx.fillText(`REKOR ${game.highScore}`, cx, 50);

  ctx.font = "20px monospace";
  const gap = 24;
  for (let i = 0; i < CONFIG.player.lives; i++) {
    ctx.fillStyle = i < game.lives ? "#ff5c7a" : "rgba(255,255,255,0.2)";
    ctx.fillText("♥", cx + (i - (CONFIG.player.lives - 1) / 2) * gap, 76);
  }
  ctx.restore();
}

/**
 * Menggambar layar game over beserta petunjuk restart (muncul setelah jeda).
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} game
 */
function drawGameOver(ctx, game) {
  const { width: w, height: h } = ctx.canvas;
  ctx.save();
  ctx.fillStyle = "rgba(5,7,15,0.7)";
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = "center";
  ctx.fillStyle = "#ff5c7a";
  ctx.font = "bold 48px monospace";
  ctx.fillText("GAME OVER", w / 2, h / 2 - 30);
  ctx.fillStyle = "#e8ecff";
  ctx.font = "22px monospace";
  ctx.fillText(`Skor ${game.score}  |  Rekor ${game.highScore}`, w / 2, h / 2 + 10);
  if (game.time - game.overAt >= CONFIG.player.restartDelaySec) {
    ctx.fillStyle = CONFIG.bullet.color;
    ctx.font = "18px monospace";
    ctx.fillText("Bersuara keras untuk main lagi", w / 2, h / 2 + 50);
  }
  ctx.restore();
}

/**
 * Menggambar game ke canvas.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} game
 */
export function drawGame(ctx, game) {
  ctx.fillStyle = "#05070f";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  drawEnemies(ctx, game.enemies);
  drawBullets(ctx, game.bullets);
  drawBombs(ctx, game.bombs);
  drawBlasts(ctx, game.blasts);
  if (game.phase === "playing") drawShip(ctx, game.player, game.time);
  drawHud(ctx, game);

  if (game.phase === "gameover") {
    drawGameOver(ctx, game);
  } else if (!game.faceDetected) {
    ctx.fillStyle = "#ffb4b4";
    ctx.font = "18px monospace";
    ctx.fillText("Wajah tidak terdeteksi", 20, ctx.canvas.height - 20);
  }
}