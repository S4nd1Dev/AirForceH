/**
 * Modul sprite: semua gambar karakter dibuat dari path vektor di canvas (tanpa file gambar),
 * sehingga ringan, tajam di ukuran berapa pun, dan tidak membutuhkan aset eksternal.
 *
 * Setiap bentuk memakai "outline ganda": garis gelap tebal di luar, isian berwarna, lalu garis
 * terang tipis di tepi. Dengan begitu bentuk tetap terbaca di latar gelap maupun terang,
 * walaupun warna isiannya mirip dengan warna latar.
 *
 * Semua fungsi menggambar langsung ke ctx dan tidak menyimpan state, kecuali daftar bintang latar.
 */

const DARK = "#05070f";
const LIGHT = "rgba(255,255,255,0.9)";

/**
 * Membuat gradien vertikal.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} y0
 * @param {number} y1
 * @param {string} c0 warna di y0
 * @param {string} c1 warna di y1
 * @returns {CanvasGradient}
 */
function vGrad(ctx, y0, y1, c0, c1) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, c0);
  g.addColorStop(1, c1);
  return g;
}

/**
 * Membuat path simetris kiri-kanan dari titik-titik setengah sisi kanan (diurutkan atas ke bawah).
 * Titik pertama dan terakhir sebaiknya berada di x = 0.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<[number, number]>} pts titik sisi kanan dalam satuan s
 * @param {number} s skala (piksel per satuan)
 */
function traceSymmetric(ctx, pts, s) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0] * s, pts[0][1] * s);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * s, pts[i][1] * s);
  for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(-pts[i][0] * s, pts[i][1] * s);
  ctx.closePath();
}

/**
 * Menggambar path yang sedang aktif dengan outline ganda: garis gelap, isian, garis terang.
 * @param {CanvasRenderingContext2D} ctx
 * @param {string | CanvasGradient} fill
 */
function outlined(ctx, fill) {
  ctx.lineJoin = "round";
  ctx.lineWidth = 5;
  ctx.strokeStyle = DARK;
  ctx.stroke();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = LIGHT;
  ctx.stroke();
}

/**
 * Menggambar lingkaran kecil berisi warna dengan garis tepi gelap.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {string} fill
 */
function dot(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = DARK;
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Pesawat pemain
// ---------------------------------------------------------------------------

/** Titik sisi kanan badan pesawat pemain (satuan s, moncong di atas). */
const PLAYER_PTS = [
  [0, -1.0],
  [0.2, -0.55],
  [0.28, -0.2],
  [0.95, 0.5],
  [0.95, 0.78],
  [0.4, 0.55],
  [0.24, 0.8],
  [0, 0.7],
];

/**
 * Menggambar pesawat pemain (moncong ke atas) lengkap dengan api mesin yang berkedip.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x pusat, piksel
 * @param {number} y pusat, piksel
 * @param {number} s ukuran (setengah tinggi pesawat), piksel
 * @param {number} t waktu dalam detik, untuk animasi api
 */
export function drawPlayerShip(ctx, x, y, s, t) {
  ctx.save();
  ctx.translate(x, y);

  // Api mesin (di belakang badan).
  const flick = 0.7 + 0.3 * Math.sin(t * 45) + 0.15 * Math.sin(t * 27);
  const len = s * (0.55 + 0.6 * flick);
  ctx.beginPath();
  ctx.moveTo(-0.15 * s, 0.65 * s);
  ctx.lineTo(0, 0.65 * s + len);
  ctx.lineTo(0.15 * s, 0.65 * s);
  ctx.closePath();
  ctx.fillStyle = vGrad(ctx, 0.65 * s, 0.65 * s + len, "#fff2a8", "rgba(255,120,30,0.15)");
  ctx.fill();

  // Badan.
  traceSymmetric(ctx, PLAYER_PTS, s);
  outlined(ctx, vGrad(ctx, -s, 0.8 * s, "#d8f6ff", "#2f7fd8"));

  // Garis aksen sayap.
  ctx.strokeStyle = "rgba(10,40,110,0.6)";
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0.36 * s, -0.02 * s);
  ctx.lineTo(0.88 * s, 0.52 * s);
  ctx.moveTo(-0.36 * s, -0.02 * s);
  ctx.lineTo(-0.88 * s, 0.52 * s);
  ctx.stroke();

  // Kokpit.
  ctx.beginPath();
  ctx.ellipse(0, -0.2 * s, 0.13 * s, 0.3 * s, 0, 0, Math.PI * 2);
  ctx.fillStyle = vGrad(ctx, -0.5 * s, 0.1 * s, "#ffffff", "#27a9ff");
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = DARK;
  ctx.stroke();

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Musuh
// ---------------------------------------------------------------------------

/**
 * Drone: musuh dasar berbentuk panah merah muda dengan mata kuning.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} r radius gambar, piksel
 * @param {number} t waktu, detik
 * @param {boolean} flash true saat baru terkena peluru (digambar putih)
 */
function drawDrone(ctx, r, t, flash) {
  traceSymmetric(
    ctx,
    [[0, -0.55], [0.95, -0.95], [0.9, -0.3], [0.3, 0.5], [0, 1.0]],
    r,
  );
  outlined(ctx, flash ? "#ffffff" : vGrad(ctx, -r, r, "#ff8fa6", "#c2233f"));
  const pulse = 0.8 + 0.2 * Math.sin(t * 8);
  dot(ctx, 0, 0.05 * r, 0.22 * r * pulse, flash ? "#ffffff" : "#ffe066");
}

/**
 * Gunner: penembak berwarna oranye dengan dua laras menghadap ke bawah.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} r
 * @param {number} t
 * @param {boolean} flash
 */
function drawGunner(ctx, r, t, flash) {
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.rect(sx * 0.5 * r - 0.09 * r, 0.4 * r, 0.18 * r, 0.75 * r);
    outlined(ctx, flash ? "#ffffff" : "#8a93b8");
  }
  traceSymmetric(
    ctx,
    [[0, -0.9], [0.45, -0.82], [0.88, -0.3], [0.88, 0.35], [0.45, 0.8], [0, 0.68]],
    r,
  );
  outlined(ctx, flash ? "#ffffff" : vGrad(ctx, -r, r, "#ffd27a", "#e0781a"));
  const pulse = 0.85 + 0.15 * Math.sin(t * 6);
  dot(ctx, 0, -0.05 * r, 0.22 * r * pulse, flash ? "#ffffff" : "#ff3b3b");
}

/**
 * Dasher: jarum hijau lemon dengan api di belakang (atas), menukik lurus ke bawah.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} r
 * @param {number} t
 * @param {boolean} flash
 */
function drawDasher(ctx, r, t, flash) {
  const flick = 0.7 + 0.3 * Math.sin(t * 50);
  ctx.beginPath();
  ctx.moveTo(-0.2 * r, -0.6 * r);
  ctx.lineTo(0, -0.6 * r - r * flick);
  ctx.lineTo(0.2 * r, -0.6 * r);
  ctx.closePath();
  ctx.fillStyle = vGrad(ctx, -1.7 * r, -0.6 * r, "rgba(255,120,30,0.15)", "#fff2a8");
  ctx.fill();

  traceSymmetric(
    ctx,
    [[0, -0.6], [0.3, -1.05], [0.5, -0.2], [0.22, 0.7], [0, 1.35]],
    r,
  );
  outlined(ctx, flash ? "#ffffff" : vGrad(ctx, -r, 1.35 * r, "#efffa0", "#5fa800"));

  ctx.beginPath();
  ctx.moveTo(0, -0.25 * r);
  ctx.lineTo(0.14 * r, 0.1 * r);
  ctx.lineTo(0, 0.45 * r);
  ctx.lineTo(-0.14 * r, 0.1 * r);
  ctx.closePath();
  ctx.fillStyle = flash ? "#ffffff" : "#ff3b3b";
  ctx.fill();
}

/**
 * Cruiser: kapal ungu besar dengan kubah dan tiga lampu meriam.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} r
 * @param {number} t
 * @param {boolean} flash
 */
function drawCruiser(ctx, r, t, flash) {
  traceSymmetric(
    ctx,
    [[0, -0.75], [0.5, -0.85], [1.0, -0.5], [1.15, 0.05], [0.8, 0.6], [0.35, 0.72], [0, 0.95]],
    r,
  );
  outlined(ctx, flash ? "#ffffff" : vGrad(ctx, -r, r, "#c9a2ff", "#43248f"));

  ctx.beginPath();
  ctx.ellipse(0, -0.15 * r, 0.34 * r, 0.3 * r, 0, 0, Math.PI * 2);
  ctx.fillStyle = flash ? "#ffffff" : vGrad(ctx, -0.45 * r, 0.15 * r, "#f4e6ff", "#9a6cff");
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = DARK;
  ctx.stroke();

  const glow = 0.6 + 0.4 * Math.sin(t * 5);
  for (const lx of [-0.55, 0, 0.55]) {
    dot(ctx, lx * r, 0.52 * r, 0.1 * r, flash ? "#ffffff" : `rgba(255,${Math.round(60 + 80 * glow)},60,1)`);
  }
}

/** Fungsi gambar per jenis musuh (kunci = ENEMY_TYPES[...].id di enemies.js). */
const ENEMY_DRAWERS = {
  drone: drawDrone,
  gunner: drawGunner,
  dasher: drawDasher,
  cruiser: drawCruiser,
};

/**
 * Menggambar bar HP kecil.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx pusat x, piksel
 * @param {number} y atas bar, piksel
 * @param {number} w lebar bar, piksel
 * @param {number} ratio sisa HP 0..1
 */
function drawHpBar(ctx, cx, y, w, ratio) {
  const h = 5;
  ctx.fillStyle = DARK;
  ctx.fillRect(cx - w / 2 - 1.5, y - 1.5, w + 3, h + 3);
  ctx.fillStyle = ratio > 0.5 ? "#7cfc8a" : ratio > 0.25 ? "#ffcf3a" : "#ff5c5c";
  ctx.fillRect(cx - w / 2, y, w * Math.max(0, ratio), h);
}

/**
 * Menggambar satu musuh sesuai jenisnya, termasuk bar HP untuk musuh yang HP-nya lebih dari 1.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number, y:number, hp:number, flash:number, def:{id:string, hp:number, radius:number}}} e
 * @param {number} t waktu, detik
 */
export function drawEnemy(ctx, e, t) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const r = e.def.radius * h;
  ctx.save();
  ctx.translate(e.x * w, e.y * h);
  ENEMY_DRAWERS[e.def.id]?.(ctx, r, t, e.flash > 0);
  ctx.restore();
  if (e.def.hp > 1) drawHpBar(ctx, e.x * w, e.y * h - r * 1.25 - 8, r * 1.7, e.hp / e.def.hp);
}

/**
 * Menggambar jalur peringatan merah di bawah dasher yang sedang membidik.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number, y:number, def:{radius:number}}} e
 * @param {number} t waktu, detik
 */
export function drawDashWarning(ctx, e, t) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const x = e.x * w;
  const half = e.def.radius * h;
  const y0 = e.y * h;
  const pulse = 0.5 + 0.5 * Math.abs(Math.sin(t * 12));
  ctx.save();
  ctx.globalAlpha = 0.18 + 0.2 * pulse;
  ctx.fillStyle = "#ff3b3b";
  ctx.fillRect(x - half, y0, half * 2, h - y0);
  ctx.globalAlpha = 0.6 + 0.4 * pulse;
  ctx.strokeStyle = "#ff6b6b";
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(x - half, y0);
  ctx.lineTo(x - half, h);
  ctx.moveTo(x + half, y0);
  ctx.lineTo(x + half, h);
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Peluru
// ---------------------------------------------------------------------------

/**
 * Menggambar peluru pemain: kapsul kuning dengan jejak memudar di belakangnya.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number, y:number}} b posisi ternormalisasi
 */
export function drawPlayerBullet(ctx, b) {
  ctx.save();
  ctx.translate(b.x * ctx.canvas.width, b.y * ctx.canvas.height);
  ctx.fillStyle = vGrad(ctx, 4, 30, "rgba(255,224,102,0.55)", "rgba(255,224,102,0)");
  ctx.fillRect(-2.5, 4, 5, 26);
  ctx.beginPath();
  ctx.ellipse(0, 0, 4.5, 11, 0, 0, Math.PI * 2);
  outlined(ctx, "#ffe066");
  ctx.restore();
}

/**
 * Menggambar peluru musuh: bola merah berpendar yang berdenyut.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number, y:number}} b posisi ternormalisasi
 * @param {number} radius radius peluru, satuan tinggi layar
 * @param {number} t waktu, detik
 */
export function drawEnemyBullet(ctx, b, radius, t) {
  const r = radius * ctx.canvas.height;
  const pulse = 1 + 0.15 * Math.sin(t * 20 + b.x * 50);
  ctx.save();
  ctx.translate(b.x * ctx.canvas.width, b.y * ctx.canvas.height);

  const glow = ctx.createRadialGradient(0, 0, r * 0.3, 0, 0, r * 2.2);
  glow.addColorStop(0, "rgba(255,60,100,0.7)");
  glow.addColorStop(1, "rgba(255,60,100,0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, r * 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, r * pulse, 0, Math.PI * 2);
  outlined(ctx, "#ff3b6b");
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.4, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Latar
// ---------------------------------------------------------------------------

/**
 * Pembangkit angka acak deterministik (mulberry32) agar posisi bintang selalu sama.
 * @param {number} seed
 * @returns {() => number} fungsi yang mengembalikan angka 0..1
 */
function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Bintang latar tiga lapis (lapisan jauh lebih lambat, kecil, dan redup: efek parallax). */
const STARS = (() => {
  const rnd = mulberry32(7);
  const speed = [0.015, 0.04, 0.09]; // layar per detik
  const size = [1, 1.5, 2.2];
  const alpha = [0.35, 0.55, 0.85];
  return Array.from({ length: 70 }, () => {
    const layer = Math.floor(rnd() * 3);
    return { x: rnd(), y: rnd(), speed: speed[layer], size: size[layer], alpha: alpha[layer] };
  });
})();

/**
 * Menggambar latar angkasa: gradien gelap dan bintang yang bergulir ke bawah.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} t waktu, detik
 */
export function drawBackground(ctx, t) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.fillStyle = vGrad(ctx, 0, h, "#0b1233", DARK);
  ctx.fillRect(0, 0, w, h);
  for (const s of STARS) {
    const y = (s.y + t * s.speed) % 1;
    ctx.fillStyle = `rgba(205,222,255,${s.alpha})`;
    ctx.fillRect(s.x * w, y * h, s.size, s.size);
  }
}