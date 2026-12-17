import './scribbles.css';

/* --------------------------------------------------------------------------
   Procedural scribbles — drawn at runtime from a seeded RNG.
   Every [data-scribble] slot gets a fresh hand-drawn scribble on each visit
   (add data-seed="N" to pin one). Stroke kinds follow the reference sheets:
   burst, loops, spiral, zigzag.
   -------------------------------------------------------------------------- */

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const R = (rng, a, b) => a + (b - a) * rng();
const f = (v) => Math.round(v * 10) / 10;

// Catmull-Rom spline through points -> SVG cubic bezier path data
function toPath(pts, closed = false) {
  if (pts.length < 2) return '';
  const at = (i) => {
    if (closed) return pts[(i + pts.length) % pts.length];
    return pts[Math.max(0, Math.min(pts.length - 1, i))];
  };
  const n = closed ? pts.length : pts.length - 1;
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return closed ? `${d}Z` : d;
}

function jitter(rng, pts, amt) {
  return pts.map(([x, y]) => [x + R(rng, -amt, amt), y + R(rng, -amt, amt)]);
}

function loopPts(rng, cx, cy, rx, ry, rot, lobes, turns, dir = 1) {
  const pts = [];
  const n = 26;
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const ph = rng() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2 * turns * dir;
    const wob = 1 + 0.1 * Math.sin(lobes * t + ph);
    const x = Math.cos(t) * rx * wob;
    const y = Math.sin(t) * ry * wob;
    pts.push([cx + x * cr - y * sr, cy + x * sr + y * cr]);
  }
  return pts;
}

/* --- burst: spiky rays with looped tips + tangled loops + slashes --------- */
function burst(rng) {
  const cx = 100;
  const cy = 100;
  const strokes = [];
  const rays = 9 + Math.floor(rng() * 4);
  const rot = rng() * Math.PI * 2;
  for (let k = 0; k < rays; k++) {
    const a = rot + (k / rays) * Math.PI * 2 + R(rng, -0.16, 0.16);
    const rOut = R(rng, 58, 90) * (k % 4 === 0 ? 1.04 : 0.93);
    const rIn = R(rng, 4, 12);
    const wob = R(rng, -10, 10);
    const nx = -Math.sin(a);
    const ny = Math.cos(a);
    const pt = (ang, rad, off) => [cx + Math.cos(ang) * rad + nx * off, cy + Math.sin(ang) * rad + ny * off];
    const pts = [
      pt(a, rIn, R(rng, -4, 4)),
      pt(a + 0.08, rOut * 0.44, wob * 0.5),
      pt(a + 0.02, rOut, wob),
      pt(a - 0.1, rOut * 0.97, wob + 9),
      pt(a - 0.21, rOut * 0.88, wob + 13),
      pt(a - 0.07, rOut * 0.5, wob * 0.45 - 4),
      pt(a + 0.3, R(rng, 8, 22), R(rng, -8, 8)),
    ];
    strokes.push({ pts, w: k % 3 === 0 ? 3.4 : 2.8, op: 0.96 });
    if (k % 2 === 0) strokes.push({ pts: jitter(rng, pts, 4), w: 1.9, op: 0.5 });
  }
  const loops = 1 + Math.floor(rng() * 2);
  for (let i = 0; i < loops; i++) {
    strokes.push({
      pts: loopPts(rng, cx, cy, R(rng, 34, 58), R(rng, 26, 46), R(rng, 0, Math.PI), 2 + Math.floor(rng() * 2), R(rng, 1.0, 1.07), rng() < 0.5 ? 1 : -1),
      w: 2.8,
      op: 0.9,
    });
  }
  const slashes = 1 + Math.floor(rng() * 2);
  for (let i = 0; i < slashes; i++) {
    const a = R(rng, 0, Math.PI);
    const r = R(rng, 62, 92);
    const dx = Math.cos(a) * r;
    const dy = Math.sin(a) * r;
    strokes.push({
      pts: [
        [cx - dx + R(rng, -4, 4), cy - dy + R(rng, -4, 4)],
        [cx + R(rng, -6, 6), cy + R(rng, -6, 6)],
        [cx + dx + R(rng, -4, 4), cy + dy + R(rng, -4, 4)],
      ],
      w: 2,
      op: 0.55,
    });
  }
  return { w: 200, h: 200, strokes };
}

/* --- loops: a loopy cursive scrawl running left to right ------------------ */
function loops(rng) {
  const W = 240;
  const H = 130;
  const strokes = [];
  const count = 2 + Math.floor(rng() * 2);
  for (let i = 0; i < count; i++) {
    const pts = [];
    const loopsN = 3 + Math.floor(rng() * 2);
    const n = loopsN * 12;
    const y0 = H * R(rng, 0.4, 0.6);
    const amp = H * R(rng, 0.2, 0.34);
    const loopR = R(rng, 9, 16);
    const ph = rng() * 6.28;
    const drift = R(rng, -6, 6);
    for (let k = 0; k <= n; k++) {
      const u = k / n;
      const t = u * Math.PI * 2 * loopsN;
      pts.push([20 + u * (W - 40) + Math.cos(t + ph) * loopR, y0 + Math.sin(t + ph) * amp + Math.sin(t * 0.5) * drift]);
    }
    strokes.push({ pts, w: i === 0 ? 3.1 : 2.1, op: i === 0 ? 0.95 : 0.55 });
  }
  return { w: W, h: H, strokes };
}

/* --- spiral: an outward scrawl ------------------------------------------- */
function spiral(rng) {
  const W = 120;
  const H = 120;
  const cx = 60;
  const cy = 60;
  const turns = R(rng, 2.0, 2.8);
  const r0 = R(rng, 4, 8);
  const r1 = R(rng, 40, 50);
  const dir = rng() < 0.5 ? 1 : -1;
  const ph = rng() * 6.28;
  const mk = (jit, shift) => {
    const pts = [];
    const n = Math.round(turns * 12);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const t = u * Math.PI * 2 * turns * dir + ph + shift;
      const r = r0 + (r1 - r0) * Math.pow(u, 0.92) + Math.sin(t * 2.7) * 1.8 + R(rng, -jit, jit);
      pts.push([cx + Math.cos(t) * r * 1.08, cy + Math.sin(t) * r * 0.92]);
    }
    return pts;
  };
  return {
    w: W,
    h: H,
    strokes: [
      { pts: mk(0.6, 0), w: 3, op: 0.95 },
      { pts: mk(1.3, 0.35), w: 1.8, op: 0.5 },
    ],
  };
}

/* --- zigzag: a back-and-forth pen scrub ----------------------------------- */
function zigzag(rng) {
  const W = 220;
  const H = 110;
  const angle = R(rng, -0.24, 0.24);
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const len = R(rng, 150, 185);
  const amp = R(rng, 20, 32);
  const teeth = 6 + Math.floor(rng() * 3);
  const cx = W / 2;
  const cy = H / 2;
  const mk = (jit) => {
    const pts = [];
    const total = teeth * 2;
    for (let i = 0; i <= total; i++) {
      const along = (i / total - 0.5) * len;
      const side = i % 2 === 0 ? 1 : -1;
      const v = side * amp * R(rng, 0.6, 1.15) + R(rng, -jit, jit);
      pts.push([cx + along * ca - v * sa + R(rng, -jit, jit), cy + along * sa + v * ca + R(rng, -jit, jit)]);
    }
    return pts;
  };
  return {
    w: W,
    h: H,
    strokes: [
      { pts: mk(1.5), w: 3, op: 0.95 },
      { pts: mk(2.6), w: 1.8, op: 0.5 },
    ],
  };
}

const KINDS = { burst, loops, spiral, zigzag };

export function renderScribble(kind, seed) {
  const gen = KINDS[kind];
  if (!gen) return '';
  const rng = mulberry32(seed);
  const { w, h, strokes } = gen(rng);
  const step = 0.075;
  const paths = strokes
    .map((st, i) => {
      const op = st.op != null ? st.op : 1;
      return `<path d="${toPath(st.pts)}" pathLength="1" stroke-width="${st.w}" style="--op:${op};--d:${(i * step).toFixed(3)}s"/>`;
    })
    .join('');
  return `<svg viewBox="0 0 ${w} ${h}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true">${paths}</svg>`;
}

export function initScribbles() {
  document.querySelectorAll('[data-scribble]').forEach((el) => {
    const kind = el.dataset.scribble;
    const seed = el.dataset.seed ? Number(el.dataset.seed) >>> 0 : (Math.random() * 0xffffffff) >>> 0;
    const html = renderScribble(kind, seed);
    if (!html) return;
    el.innerHTML = html;
    el.classList.add('is-ready');
    el.dataset.seedUsed = String(seed);
  });
}
