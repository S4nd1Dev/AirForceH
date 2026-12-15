import { CONFIG } from "./config.js";

/**
 * Modul musuh: definisi jenis musuh, pemilihan jenis saat muncul, dan perilaku tiap jenis.
 *
 * Semua koordinat ternormalisasi (0..1); jarak dan kecepatan dalam satuan tinggi layar
 * (kecepatan per detik). Untuk arah tembakan, selisih x dikalikan rasio aspek agar sudutnya benar.
 *
 * Jenis musuh:
 * - drone  : turun sambil bergoyang, tidak menyerang. Satu-satunya jenis di awal permainan.
 * - gunner : turun lalu melayang di atas sambil bergeser kiri-kanan dan menembak ke arah pemain,
 *            kemudian pergi lagi ke atas jika tidak dikalahkan.
 * - dasher : berhenti di atas, membidik lajur pemain (ada peringatan merah), lalu menukik cepat.
 * - cruiser: besar, lambat, HP tebal, menembakkan sebaran tiga peluru.
 *
 * Musuh yang meninggalkan layar dalam keadaan hidup ditandai `escaped` (penaltinya dihitung di game.js).
 */

const ASPECT = CONFIG.canvas.width / CONFIG.canvas.height;

/** Jumlah maksimum musuh penembak (gunner + cruiser) yang boleh hidup bersamaan. */
export const MAX_SHOOTERS = 2;

/** Radius tabrakan peluru musuh (satuan tinggi layar). */
export const ENEMY_BULLET_RADIUS = 0.018;

/**
 * Definisi jenis musuh. `unlock` = tingkat kesulitan (0..1) saat jenis ini mulai muncul,
 * `weight` = bobot peluang relatif di antara jenis yang sudah terbuka.
 */
export const ENEMY_TYPES = {
  drone: {
    id: "drone",
    hp: 1,
    radius: 0.04,
    points: 10,
    speedMul: 1,
    unlock: 0,
    weight: 5,
    shooter: false,
  },
  gunner: {
    id: "gunner",
    hp: 2,
    radius: 0.05,
    points: 30,
    unlock: 0.15,
    weight: 3,
    shooter: true,
    enterSpeed: 0.3, // kecepatan turun menuju posisi melayang
    hoverY: [0.14, 0.28], // rentang ketinggian melayang
    hoverSec: 7, // lama melayang sebelum pergi
    strafeAmp: 0.22, // simpangan geser kiri-kanan (relatif lebar layar)
    strafeFreq: 1.1, // rad/detik
    fireEvery: [1.8, 2.6], // jeda tembak (detik), memendek seiring kesulitan
    bulletSpeed: 0.42,
  },
  dasher: {
    id: "dasher",
    hp: 1,
    radius: 0.036,
    points: 25,
    unlock: 0.3,
    weight: 2,
    shooter: false,
    enterSpeed: 0.55,
    holdY: [0.1, 0.2], // ketinggian berhenti untuk membidik
    telegraphSec: 1.0, // lama peringatan sebelum menukik
    lockFrac: 0.7, // bagian awal peringatan saat dasher masih mengikuti pemain; sisanya terkunci
    dashSpeed: 0.95,
  },
  cruiser: {
    id: "cruiser",
    hp: 5,
    radius: 0.075,
    points: 80,
    speedMul: 0.4,
    unlock: 0.55,
    weight: 1.5,
    shooter: true,
    fireEvery: [2.2, 3.0],
    bulletSpeed: 0.38,
    spread: 0.35, // sudut antar peluru dalam sebaran (radian)
  },
};

/**
 * Interpolasi linear.
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Angka acak dalam rentang [a, b).
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
const rand = (a, b) => a + Math.random() * (b - a);

/**
 * Membatasi nilai ke rentang [lo, hi].
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Memilih jenis musuh berikutnya secara acak berbobot dari jenis yang sudah terbuka.
 * Jenis penembak dikeluarkan dari pilihan jika batas MAX_SHOOTERS sudah tercapai.
 * @param {number} difficulty tingkat kesulitan 0..1
 * @param {number} shootersAlive jumlah penembak yang sedang hidup
 * @returns {object} salah satu nilai ENEMY_TYPES
 */
export function pickEnemyType(difficulty, shootersAlive) {
  const pool = Object.values(ENEMY_TYPES).filter(
    (t) => difficulty >= t.unlock && !(t.shooter && shootersAlive >= MAX_SHOOTERS),
  );
  let roll = Math.random() * pool.reduce((sum, t) => sum + t.weight, 0);
  for (const t of pool) {
    roll -= t.weight;
    if (roll <= 0) return t;
  }
  return pool[0];
}

/**
 * Menghitung jeda tembak berikutnya; memendek hingga 35% pada kesulitan maksimum.
 * @param {{def:{fireEvery:[number, number]}, d:number}} e
 * @returns {number} detik
 */
function nextFireDelay(e) {
  return rand(e.def.fireEvery[0], e.def.fireEvery[1]) * lerp(1, 0.65, e.d);
}

/**
 * Membuat satu musuh di tepi atas layar pada posisi x acak.
 * @param {object} def salah satu nilai ENEMY_TYPES
 * @param {number} difficulty tingkat kesulitan 0..1 saat muncul
 * @returns {object} state musuh
 */
export function createEnemy(def, difficulty) {
  const margin = 0.1;
  const baseX = margin + Math.random() * (1 - 2 * margin);
  const e = {
    def,
    hp: def.hp,
    d: difficulty,
    baseX,
    x: baseX,
    y: -def.radius,
    speed: lerp(CONFIG.enemy.speedStart, CONFIG.enemy.speedEnd, difficulty) * (def.speedMul ?? 1),
    phase: Math.random() * Math.PI * 2,
    age: 0,
    state: "enter",
    stateTime: 0,
    flash: 0, // sisa waktu kilatan putih saat terkena peluru
    dead: false,
    escaped: false,
    penalized: false,
    fireTimer: 0,
    hoverY: def.hoverY ? rand(def.hoverY[0], def.hoverY[1]) : 0,
    holdY: def.holdY ? rand(def.holdY[0], def.holdY[1]) : 0,
  };
  if (def.fireEvery) e.fireTimer = nextFireDelay(e);
  return e;
}

/**
 * Sudut bidikan dari musuh ke pemain (di ruang yang sudah dikoreksi rasio aspek).
 * Komponen vertikal dibatasi minimal ke bawah agar peluru tidak pernah melesat ke atas atau mendatar.
 * @param {{x:number, y:number}} e
 * @param {{x:number, y:number}} player
 * @returns {number} radian
 */
function aimAngle(e, player) {
  const dx = (player.x - e.x) * ASPECT;
  const dy = Math.max(player.y - e.y, 0.25);
  return Math.atan2(dy, dx);
}

/**
 * Menembakkan peluru ke arah pemain, dengan sudut tambahan per peluru (untuk sebaran).
 * @param {object} e musuh penembak
 * @param {{x:number, y:number}} player
 * @param {(x:number, y:number, vx:number, vy:number) => void} shoot callback pembuat peluru
 * @param {number[]} offsets selisih sudut tiap peluru terhadap bidikan lurus (radian)
 * @param {number} speed kecepatan peluru (tinggi layar per detik)
 */
function fireAt(e, player, shoot, offsets, speed) {
  const base = aimAngle(e, player);
  for (const off of offsets) {
    const a = base + off;
    // vx dibagi ASPECT karena x ternormalisasi terhadap lebar layar, bukan tinggi.
    shoot(e.x, e.y + e.def.radius * 0.6, (Math.cos(a) * speed) / ASPECT, Math.sin(a) * speed);
  }
}

/**
 * Menandai musuh meninggalkan layar dalam keadaan hidup (dihitung sebagai "lolos" di game.js).
 * @param {object} e
 */
function leave(e) {
  e.escaped = true;
  e.dead = true;
}

/**
 * Gerak turun sambil bergoyang, dipakai drone dan cruiser. Lolos jika melewati tepi bawah.
 * @param {object} e
 * @param {number} dt
 */
function moveDown(e, dt) {
  e.y += e.speed * dt;
  e.x = e.baseX + Math.sin(e.age * CONFIG.enemy.swayFreq + e.phase) * CONFIG.enemy.swayAmp;
  if (e.y - e.def.radius > 1) leave(e);
}

/** Perilaku per jenis musuh. Tanda tangan: (musuh, dt, pemain, callbackTembak). */
const BEHAVIORS = {
  drone(e, dt) {
    moveDown(e, dt);
  },

  cruiser(e, dt, player, shoot) {
    moveDown(e, dt);
    if (e.y > 0.05) e.fireTimer -= dt; // timer baru berjalan setelah masuk layar
    if (e.fireTimer <= 0 && e.y < 0.75) {
      fireAt(e, player, shoot, [-e.def.spread, 0, e.def.spread], e.def.bulletSpeed);
      e.fireTimer = nextFireDelay(e);
    }
  },

  gunner(e, dt, player, shoot) {
    const def = e.def;
    if (e.state === "enter") {
      e.y += def.enterSpeed * dt;
      if (e.y >= e.hoverY) {
        e.state = "hover";
        e.stateTime = 0;
      }
    } else if (e.state === "hover") {
      e.x = clamp(e.baseX + Math.sin(e.stateTime * def.strafeFreq) * def.strafeAmp, 0.06, 0.94);
      e.y = e.hoverY + Math.sin(e.age * 2.2) * 0.01;
      e.fireTimer -= dt;
      if (e.fireTimer <= 0) {
        fireAt(e, player, shoot, [0], def.bulletSpeed);
        e.fireTimer = nextFireDelay(e);
      }
      if (e.stateTime >= def.hoverSec) e.state = "leave";
    } else {
      e.y -= def.enterSpeed * 1.6 * dt;
      if (e.y + def.radius < 0) leave(e);
    }
  },

  dasher(e, dt, player) {
    const def = e.def;
    if (e.state === "enter") {
      e.y += def.enterSpeed * dt;
      if (e.y >= e.holdY) {
        e.state = "aim";
        e.stateTime = 0;
      }
    } else if (e.state === "aim") {
      // Mengikuti pemain di awal peringatan, lalu terkunci supaya pemain punya waktu menghindar.
      if (e.stateTime < def.telegraphSec * def.lockFrac) {
        e.x += (player.x - e.x) * Math.min(1, 5 * dt);
      }
      if (e.stateTime >= def.telegraphSec) {
        e.state = "dash";
        e.stateTime = 0;
      }
    } else {
      e.y += def.dashSpeed * dt;
      if (e.y - def.radius > 1) leave(e);
    }
  },
};

/**
 * Memperbarui satu musuh satu frame sesuai jenisnya.
 * @param {object} e
 * @param {number} dt detik
 * @param {{x:number, y:number}} player posisi pemain (untuk membidik)
 * @param {(x:number, y:number, vx:number, vy:number) => void} shoot callback pembuat peluru musuh
 */
export function updateEnemy(e, dt, player, shoot) {
  e.age += dt;
  e.stateTime += dt;
  e.flash = Math.max(0, e.flash - dt);
  BEHAVIORS[e.def.id](e, dt, player, shoot);
}