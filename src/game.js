import { CONFIG } from "./config.js";
import {
  drawBackground,
  drawDashWarning,
  drawEnemy,
  drawEnemyBullet,
  drawPlayerBullet,
  drawPlayerShip,
} from "./sprites.js";
import { ENEMY_BULLET_RADIUS, createEnemy, pickEnemyType, updateEnemy } from "./enemies.js";

/**
 * Modul game: state pesawat, peluru, musuh, bom, skor, kombo, dan nyawa.
 * Pesawat mengikuti hidung, menembak saat suara keras terdeteksi, dan membom saat nada tinggi terdeteksi.
 *
 * Koordinat semua objek ternormalisasi (0..1). Untuk jarak, selisih x dikalikan rasio aspek
 * sehingga semua perhitungan tabrakan berada dalam satuan "tinggi layar".
 *
 * Aturan musuh yang lolos: tidak mengurangi nyawa (supaya kegagalan deteksi suara tidak terlalu
 * menghukum pemain), tetapi tidak memberi poin, memotong skor, dan mereset kombo.
 */

const ASPECT = CONFIG.canvas.width / CONFIG.canvas.height;
const BULLET_R = CONFIG.bullet.radius / CONFIG.canvas.height; // radius peluru (piksel) ke satuan tinggi layar
const BLAST_SEC = 0.35; // durasi efek ledakan kecil
const POPUP_SEC = 0.9; // durasi teks melayang (+poin / lolos)
const MAX_DT = 0.05; // batas dt agar tab yang sempat di-background tidak membuat objek melompat
const SHIP_SIZE = 24; // setengah tinggi gambar pesawat, piksel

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
    combo: 0, // jumlah musuh dikalahkan berturut-turut tanpa terkena/kecolongan
    highScore,
    spawnTimer: CONFIG.enemy.firstSpawnDelay,
    bullets: [],
    enemyBullets: [],
    bombs: [],
    enemies: [],
    blasts: [], // efek ledakan kecil saat musuh/pesawat hancur
    popups: [], // teks melayang: +poin atau LOLOS
    events: [], // antrean kejadian untuk suara efek; dikosongkan oleh main.js tiap frame
  };
}

/**
 * Menembakkan satu peluru dari moncong pesawat.
 * @param {object} game
 */
export function fireBullet(game) {
  game.bullets.push({ x: game.player.x, y: game.player.y - 0.04 });
  game.events.push({ type: "shoot" });
}

/**
 * Meledakkan bom: gelombang kejut melebar dari posisi pesawat, menghancurkan musuh
 * dan menghapus peluru musuh di dalam radiusnya.
 * @param {object} game
 */
export function fireBomb(game) {
  game.bombs.push({ x: game.player.x, y: game.player.y, age: 0 });
  game.events.push({ type: "bomb" });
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
 * Pengali skor dari kombo saat ini (1 sampai comboMaxMult).
 * @param {number} combo
 * @returns {number}
 */
function comboMultiplier(combo) {
  const s = CONFIG.scoring;
  return Math.min(s.comboMaxMult, 1 + Math.floor(combo / s.comboStep));
}

/**
 * Menambah teks melayang.
 * @param {object} game
 * @param {number} x
 * @param {number} y
 * @param {string} text
 * @param {string} color
 */
function addPopup(game, x, y, text, color) {
  game.popups.push({ x, y, text, color, age: 0 });
}

/**
 * Memunculkan satu musuh dengan jenis yang dipilih sesuai kesulitan dan jumlah penembak yang hidup.
 * @param {object} game
 */
function spawnEnemy(game) {
  const d = difficulty(game);
  const shooters = game.enemies.filter((e) => e.def.shooter && !e.dead).length;
  game.enemies.push(createEnemy(pickEnemyType(d, shooters), d));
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
 * Menghancurkan musuh: tandai mati, tambah skor berpengali kombo (opsional), dan buat efek ledakan.
 * @param {object} game
 * @param {object} e
 * @param {boolean} [scored=true] false bila musuh hancur karena menabrak pemain
 */
function destroyEnemy(game, e, scored = true) {
  if (e.dead) return;
  e.dead = true;
  if (scored) {
    const multBefore = comboMultiplier(game.combo);
    game.combo += 1;
    const multNow = comboMultiplier(game.combo);
    game.events.push({ type: "kill", big: e.def.hp >= 2 });
    if (multNow > multBefore) game.events.push({ type: "combo", mult: multNow });
    const points = e.def.points * multNow;
    game.score += points;
    game.highScore = Math.max(game.highScore, game.score);
    addPopup(game, e.x, e.y, `+${points}`, "#ffe066");
  }
  game.blasts.push({ x: e.x, y: e.y, age: 0, size: e.def.radius * 2.2, color: "#ffb347" });
}

/**
 * Menerapkan penalti musuh lolos: tanpa poin, skor dipotong, kombo direset. Nyawa tidak berkurang.
 * @param {object} game
 * @param {object} e
 */
function penalizeEscape(game, e) {
  const loss = Math.min(game.score, Math.ceil(e.def.points * CONFIG.scoring.escapePenaltyRatio));
  game.score -= loss;
  game.combo = 0;
  game.events.push({ type: "escape" });
  const px = Math.min(0.9, Math.max(0.1, e.x));
  const py = Math.min(0.92, Math.max(0.1, e.y));
  addPopup(game, px, py, loss > 0 ? `LOLOS -${loss}` : "LOLOS", "#ff6b6b");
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
  else game.events.push({ type: "hit" });
}

/**
 * Menggerakkan semua musuh sesuai perilaku jenisnya dan memproses musuh yang lolos.
 * @param {object} game
 * @param {number} dt
 */
function updateEnemies(game, dt) {
  const shoot = (x, y, vx, vy) => {
    game.enemyBullets.push({ x, y, vx, vy, dead: false });
    game.events.push({ type: "enemyShoot" });
  };
  for (const e of game.enemies) {
    if (e.dead) continue;
    updateEnemy(e, dt, game.player, shoot);
    if (e.def.id === "dasher") {
      // Suara peringatan sekali saat mulai membidik, dan sekali saat mulai menukik.
      if (e.state === "aim" && !e.warned) {
        e.warned = true;
        game.events.push({ type: "dashWarn" });
      } else if (e.state === "dash" && !e.dashed) {
        e.dashed = true;
        game.events.push({ type: "dash" });
      }
    }
    if (e.escaped && !e.penalized) {
      e.penalized = true;
      penalizeEscape(game, e);
    }
  }
}

/**
 * Menggerakkan peluru pemain ke atas lalu memeriksa tabrakannya dengan musuh.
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
 * Menggerakkan peluru musuh dan membuang yang keluar layar.
 * @param {object} game
 * @param {number} dt
 */
function updateEnemyBullets(game, dt) {
  for (const b of game.enemyBullets) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.x < -0.05 || b.x > 1.05 || b.y < -0.05 || b.y > 1.05) b.dead = true;
  }
}

/**
 * Memperbesar gelombang bom, menghancurkan semua musuh yang tersapu (tidak peduli HP),
 * dan menghapus peluru musuh di dalam gelombang.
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
    for (const b of game.enemyBullets) {
      if (!b.dead && dist(b, bm) <= r) b.dead = true;
    }
  }
  game.bombs = game.bombs.filter((bm) => bm.age < CONFIG.bomb.duration);
}

/**
 * Mengurangi satu nyawa, mereset kombo, memberi masa kedap, dan memicu game over bila nyawa habis.
 * @param {object} game
 */
function loseLife(game) {
  game.lives -= 1;
  game.combo = 0;
  game.player.invulnerable = CONFIG.player.invulnerableSec;
  game.blasts.push({ x: game.player.x, y: game.player.y, age: 0, size: 0.1, color: "#4fd1ff" });
  if (game.lives <= 0) {
    game.phase = "gameover";
    game.overAt = game.time;
    game.events.push({ type: "gameover" });
  } else {
    game.events.push({ type: "playerHit" });
  }
}

/**
 * Memeriksa tabrakan pemain dengan peluru musuh dan tubuh musuh. Dilewati selama masa kedap.
 * Peluru dan musuh yang mengenai pemain ikut hancur (musuh tanpa poin).
 * @param {object} game
 */
function updatePlayerHits(game) {
  if (game.player.invulnerable > 0) return;
  for (const b of game.enemyBullets) {
    if (b.dead) continue;
    if (dist(b, game.player) <= ENEMY_BULLET_RADIUS + CONFIG.player.hitRadius) {
      b.dead = true;
      loseLife(game);
      return;
    }
  }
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
 * Menua efek ledakan dan teks melayang, membuang yang sudah selesai.
 * @param {object} game
 * @param {number} dt
 */
function updateEffects(game, dt) {
  for (const b of game.blasts) b.age += dt;
  game.blasts = game.blasts.filter((b) => b.age < BLAST_SEC);
  for (const p of game.popups) p.age += dt;
  game.popups = game.popups.filter((p) => p.age < POPUP_SEC);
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
  updateEffects(game, step);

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
  updateEnemyBullets(game, step);
  updateBombs(game, step);
  updatePlayerHits(game);
  game.enemies = game.enemies.filter((e) => !e.dead);
  game.enemyBullets = game.enemyBullets.filter((b) => !b.dead);
}

/**
 * Menulis teks dengan garis tepi gelap agar terbaca di atas latar apa pun.
 * Warna isian harus sudah diatur lewat ctx.fillStyle.
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x
 * @param {number} y
 */
function label(ctx, text, x, y) {
  ctx.lineJoin = "round";
  ctx.lineWidth = 4;
  ctx.strokeStyle = "rgba(5,7,15,0.9)";
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
}

/**
 * Menggambar semua musuh; dasher yang sedang membidik diberi jalur peringatan lebih dulu.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} game
 */
function drawEnemies(ctx, game) {
  for (const e of game.enemies) {
    if (e.def.id === "dasher" && e.state === "aim") drawDashWarning(ctx, e, game.time);
  }
  for (const e of game.enemies) drawEnemy(ctx, e, game.time);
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
 * Menggambar teks melayang (naik pelan dan memudar).
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<{x:number,y:number,age:number,text:string,color:string}>} popups
 */
function drawPopups(ctx, popups) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "bold 16px monospace";
  for (const p of popups) {
    const t = p.age / POPUP_SEC;
    ctx.globalAlpha = 1 - t;
    ctx.fillStyle = p.color;
    label(ctx, p.text, p.x * w, p.y * h - t * 0.06 * h);
  }
  ctx.restore();
}

/**
 * Menggambar skor, rekor, nyawa, dan kombo di tengah atas layar.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} game
 */
function drawHud(ctx, game) {
  const cx = ctx.canvas.width / 2;
  ctx.save();
  ctx.textAlign = "center";
  ctx.fillStyle = "#e8ecff";
  ctx.font = "bold 24px monospace";
  label(ctx, `SKOR ${game.score}`, cx, 32);
  ctx.font = "12px monospace";
  ctx.fillStyle = "#9aa3c7";
  label(ctx, `REKOR ${game.highScore}`, cx, 50);

  ctx.font = "20px monospace";
  const gap = 24;
  for (let i = 0; i < CONFIG.player.lives; i++) {
    ctx.fillStyle = i < game.lives ? "#ff5c7a" : "rgba(255,255,255,0.25)";
    label(ctx, "♥", cx + (i - (CONFIG.player.lives - 1) / 2) * gap, 76);
  }

  if (game.combo >= 2) {
    ctx.font = "bold 15px monospace";
    ctx.fillStyle = comboMultiplier(game.combo) > 1 ? CONFIG.bomb.color : "#e8ecff";
    label(ctx, `KOMBO ${game.combo}  x${comboMultiplier(game.combo)}`, cx, 98);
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
  drawBackground(ctx, game.time);
  drawEnemies(ctx, game);
  for (const b of game.enemyBullets) drawEnemyBullet(ctx, b, ENEMY_BULLET_RADIUS, game.time);
  for (const b of game.bullets) drawPlayerBullet(ctx, b);
  drawBombs(ctx, game.bombs);
  drawBlasts(ctx, game.blasts);

  const p = game.player;
  const blinkOff = p.invulnerable > 0 && Math.floor(game.time * 10) % 2 === 0;
  if (game.phase === "playing" && !blinkOff) {
    drawPlayerShip(ctx, p.x * ctx.canvas.width, p.y * ctx.canvas.height, SHIP_SIZE, game.time);
  }

  drawPopups(ctx, game.popups);
  drawHud(ctx, game);

  if (game.phase === "gameover") {
    drawGameOver(ctx, game);
  } else if (!game.faceDetected) {
    ctx.fillStyle = "#ffb4b4";
    ctx.font = "18px monospace";
    ctx.fillText("Wajah tidak terdeteksi", 20, ctx.canvas.height - 20);
  }
}