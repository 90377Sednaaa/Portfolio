// Generates hand-drawn, crayon/ink-style SVG doodles and writes them to src/doodles.js.
// Run with: node scripts/gen-doodles.mjs            (regenerate src/doodles.js)
//           node scripts/gen-doodles.mjs --preview  (also write .doodle-preview.html)
//
// Every doodle is built from multi-pass "sketch" strokes (2-3 jittered passes per line),
// hatch fills made of short strokes, and a unique crayon filter (low-frequency wobble +
// high-frequency ragged edge + slight dry-ink grain) whose id is `cr-<name>`.
// All fills stay `none`; hatching is strokes. Site CSS sets stroke-width on the <svg>
// (2.4 default, 2.2 meadow, 4/4.6 for star/asterisk), so star/asterisk outlines inherit
// width and only their secondary passes / hatch set a per-path stroke-width.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outFile = resolve(__dirname, '../src/doodles.js');
const previewFile = resolve(__dirname, '../.doodle-preview.html');

/* -------------------------------------------------------------------------- */
/*  Core helpers                                                              */
/* -------------------------------------------------------------------------- */

// Deterministic pseudo-random so builds are stable
function mulberry32(seed) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Independent RNG per doodle so tuning one never shifts the others
function makeRng(seed) {
  const r = mulberry32(seed);
  return {
    r,
    range: (a, b) => a + (b - a) * r(),
    jit: (v, a) => v + (r() * 2 - 1) * a,
    sign: () => (r() < 0.5 ? -1 : 1),
    chance: (p) => r() < p,
    int: (a, b) => Math.floor(a + (b - a + 1) * r()),
  };
}

const n = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Catmull-Rom spline -> cubic bezier path
function smooth(points, closed = false) {
  const p = points.map(([x, y]) => [n(x), n(y)]);
  if (p.length < 2) return '';
  const len = p.length;
  const get = (i) => {
    if (closed) return p[(i + len) % len];
    if (i < 0) return p[0];
    if (i >= len) return p[len - 1];
    return p[i];
  };
  let d = `M${p[0][0]} ${p[0][1]}`;
  const last = closed ? len : len - 1;
  for (let i = 0; i < last; i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${n(c1x)} ${n(c1y)} ${n(c2x)} ${n(c2y)} ${p2[0]} ${p2[1]}`;
  }
  if (closed) d += 'Z';
  return d;
}

function jitter(points, rng, amt = 1.2) {
  return points.map(([x, y]) => [x + rng.range(-amt, amt), y + rng.range(-amt, amt)]);
}

function scalePts(points, cx, cy, s, dx = 0, dy = 0) {
  return points.map(([x, y]) => [cx + (x - cx) * s + dx, cy + (y - cy) * s + dy]);
}

function rotatePts(points, cx, cy, a) {
  const ca = Math.cos(a), sa = Math.sin(a);
  return points.map(([x, y]) => [cx + (x - cx) * ca - (y - cy) * sa, cy + (x - cx) * sa + (y - cy) * ca]);
}

// Single path element; omit width to inherit the site's stroke-width
function P(d, w, cls) {
  return `<path${cls ? ` class="${cls}"` : ''} d="${d}"${w != null ? ` stroke-width="${w}"` : ''}/>`;
}

function segsD(segs) {
  return segs.map(([a, b, c, d]) => `M${n(a)} ${n(b)}L${n(c)} ${n(d)}`).join('');
}

// Parallel hatch lines clipped to a closed polygon (even-odd). Returns [x1,y1,x2,y2][].
function hatchPolygon(poly, angleDeg, gap, rng, { inset = 2.4, jitterY = 0.9, minLen = 3 } = {}) {
  const a = (angleDeg * Math.PI) / 180;
  const ca = Math.cos(a), sa = Math.sin(a);
  const toLocal = ([x, y]) => [x * ca + y * sa, -x * sa + y * ca];
  const toWorld = ([x, y]) => [x * ca - y * sa, x * sa + y * ca];
  const rp = poly.map(toLocal);
  const ys = rp.map((p) => p[1]);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const segs = [];
  let y = minY + gap * rng.range(0.4, 0.7);
  while (y < maxY - gap * 0.15) {
    const xs = [];
    for (let i = 0; i < rp.length; i++) {
      const p = rp[i], q = rp[(i + 1) % rp.length];
      if ((p[1] <= y && q[1] > y) || (q[1] <= y && p[1] > y)) {
        const t = (y - p[1]) / (q[1] - p[1]);
        xs.push(p[0] + (q[0] - p[0]) * t);
      }
    }
    xs.sort((m, k) => m - k);
    for (let j = 0; j + 1 < xs.length; j += 2) {
      const x1 = xs[j] + rng.range(inset * 0.5, inset * 1.3);
      const x2 = xs[j + 1] - rng.range(inset * 0.5, inset * 1.3);
      if (x2 - x1 > minLen) {
        const yy = y + rng.range(-jitterY, jitterY);
        const p1 = toWorld([x1, yy + rng.range(-0.7, 0.7)]);
        const p2 = toWorld([x2, yy + rng.range(-0.7, 0.7)]);
        segs.push([p1[0], p1[1], p2[0], p2[1]]);
      }
    }
    y += gap * rng.range(0.82, 1.18);
  }
  return segs;
}

// Crayon filter: low-freq wobble + high-freq ragged edge + dry-ink alpha grain.
// Uses userSpaceOnUse with padding around the viewBox so nothing clips at the edges.
function crayonFilter(name, w, h, o = {}) {
  const seed = o.seed ?? 7;
  const wobFreq = o.wobFreq ?? '0.035';
  const wobScale = o.wobScale ?? 3.0;
  const roughFreq = o.roughFreq ?? 0.5;
  const roughScale = o.roughScale ?? 1.1;
  const grain = o.grain ?? 0.33;
  const pad = 12;
  const k = 8;
  const grainStep = grain > 0
    ? `<feColorMatrix in="rg" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${k} ${(-k * grain).toFixed(2)}" result="m"/>` +
      `<feComposite in="d2" in2="m" operator="in"/>`
    : '';
  return (
    `<defs><filter id="cr-${name}" filterUnits="userSpaceOnUse" x="${-pad}" y="${-pad}" width="${w + pad * 2}" height="${h + pad * 2}" color-interpolation-filters="sRGB">` +
    `<feTurbulence type="fractalNoise" baseFrequency="${wobFreq}" numOctaves="2" seed="${seed}" result="wob"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="wob" scale="${wobScale}" xChannelSelector="R" yChannelSelector="G" result="d1"/>` +
    `<feTurbulence type="fractalNoise" baseFrequency="${roughFreq}" numOctaves="2" seed="${(seed * 7 + 13) % 997}" result="rg"/>` +
    `<feDisplacementMap in="d1" in2="rg" scale="${roughScale}" xChannelSelector="R" yChannelSelector="G" result="d2"/>` +
    grainStep +
    `</filter></defs>`
  );
}

/* -------------------------------------------------------------------------- */
/*  1. orb: dense tangle of big overlapping loops + long wandering tail       */
/* -------------------------------------------------------------------------- */
function makeOrb() {
  const rng = makeRng(101);
  const cx = 200, cy = 200;
  let out = '';
  // [rx, ry, rotation, offsetX, offsetY, width]
  const loops = [
    [146, 94, -0.38, -10, 4, 2.6],
    [136, 102, 0.52, 8, -6, 2.5],
    [124, 86, 1.05, 10, 8, 2.4],
    [138, 74, 0.12, -2, 10, 2.4],
    [110, 114, -0.9, 12, -8, 2.5],
    [94, 68, 1.5, -10, -8, 2.3],
    [128, 60, 2.2, 6, 4, 2.3],
    // inner tangle core
    [62, 40, 0.3, -6, 4, 2.2],
    [54, 46, 1.3, 8, -6, 2.2],
    [42, 34, 2.4, -2, 6, 2.1],
  ];
  loops.forEach(([rx, ry, rot, ox, oy, w]) => {
    const nPts = 24;
    const base = [];
    const p1 = rng.range(0, 6.28), p2 = rng.range(0, 6.28);
    const a1 = rng.range(0.04, 0.1), a2 = rng.range(0.03, 0.07);
    for (let i = 0; i < nPts; i++) {
      const t = (i / nPts) * Math.PI * 2;
      const rr = 1 + a1 * Math.sin(2 * t + p1) + a2 * Math.sin(3 * t + p2);
      const x = Math.cos(t) * rx * rr;
      const y = Math.sin(t) * ry * rr;
      base.push([cx + ox + x * Math.cos(rot) - y * Math.sin(rot), cy + oy + x * Math.sin(rot) + y * Math.cos(rot)]);
    }
    out += P(smooth(jitter(base, rng, 1.6), true), w);
    out += P(smooth(jitter(rotatePts(base, cx + ox, cy + oy, rng.range(-0.05, 0.05)), rng, 3.6), true), +(w - 0.7).toFixed(1));
  });
  // long wandering tail running through the orb, top to bottom
  const tail = [];
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = 8 + t * 384;
    const x = cx + Math.sin(t * Math.PI * 3.0 + 0.45) * 42 + (t - 0.5) * 76;
    tail.push([x, y]);
  }
  out += P(smooth(jitter(tail, rng, 1.5)), 2.8);
  out += P(smooth(jitter(tail, rng, 3.6)), 1.9);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  2. knot / knot2 / scribble-band: dense horizontal scribble bands          */
/* -------------------------------------------------------------------------- */
function makeBand(seed, opts = {}) {
  const { W = 600, H = 200, strokes = 3, sweeps = 4, amp = 1, spread = 34, accents = 3 } = opts;
  const rng = makeRng(seed);
  const out = [];
  const emit = (pts, w1, w2) => {
    out.push(P(smooth(jitter(pts, rng, 1.4)), w1));
    out.push(P(smooth(jitter(pts, rng, 2.6)), w2));
  };
  for (let s = 0; s < strokes; s++) {
    const pts = [];
    let dir = s % 2 === 0 ? 1 : -1;
    const nSweeps = sweeps + (s === 0 ? 1 : 0);
    let x0 = dir > 0 ? 10 + rng.range(0, 12) : W - 10 - rng.range(0, 12);
    for (let k = 0; k < nSweeps; k++) {
      const margin = 32 + rng.range(0, 16);
      const x1 = dir > 0 ? W - margin : margin;
      const baseY = 100 + rng.range(-spread, spread);
      const a1 = rng.range(16, 42) * amp, f1 = rng.range(1.1, 2.4), ph1 = rng.range(0, 6.28);
      const a2 = rng.range(5, 15) * amp, f2 = rng.range(2.8, 5.2), ph2 = rng.range(0, 6.28);
      const slope = rng.range(-20, 20);
      // occasional tall spike, like a marker flicking up out of the band
      const spikes = [];
      const ns = rng.chance(0.75) ? 1 : 0;
      for (let q = 0; q < ns + (rng.chance(0.4) ? 1 : 0); q++) {
        spikes.push({ t0: rng.range(0.12, 0.88), w: rng.range(0.018, 0.045), amp: rng.sign() * rng.range(28, 58) * amp });
      }
      const segN = 24;
      const seg = [];
      for (let i = 0; i <= segN; i++) {
        const t = i / segN;
        let y = baseY + slope * (t - 0.5) + a1 * Math.sin(t * Math.PI * f1 + ph1) + a2 * Math.sin(t * Math.PI * f2 + ph2);
        for (const sp of spikes) y += sp.amp * Math.exp(-((t - sp.t0) ** 2) / (2 * sp.w * sp.w));
        seg.push([x0 + (x1 - x0) * t, clamp(y, 15, H - 15)]);
      }
      if (k === 0) pts.push(...seg); else pts.push(...seg.slice(1));
      // turnaround loop at the edge
      const end = seg[seg.length - 1];
      const loopR = rng.range(11, 23);
      const up = rng.sign();
      const loop = [
        [end[0] + dir * loopR * 0.85, end[1] + up * loopR * 0.6],
        [end[0] + dir * loopR * 1.0, end[1] + up * loopR * 1.3],
        [end[0] + dir * loopR * 0.3, end[1] + up * loopR * 1.75],
        [end[0] - dir * loopR * 0.25, end[1] + up * loopR * 1.05],
      ].map(([x, y]) => [clamp(x, 8, W - 8), clamp(y, 10, H - 10)]);
      pts.push(...loop);
      x0 = loop[loop.length - 1][0];
      dir = -dir;
    }
    emit(pts, 2.3, 1.7);
  }
  // a couple of near-straight crossing sweeps with a sharp spike for angular crisscross
  for (let q = 0; q < (opts.flat ?? 2); q++) {
    const pts = [];
    const segN = 18;
    const dir = q % 2 === 0 ? 1 : -1;
    const x0 = dir > 0 ? 14 : W - 14, x1 = dir > 0 ? W - 14 : 14;
    const yA = 100 + rng.range(-spread, spread), yB = 100 + rng.range(-spread, spread);
    const ph = rng.range(0, 6.28), f = rng.range(1.5, 3.2), a = rng.range(4, 11);
    const spk = { t0: rng.range(0.2, 0.8), w: rng.range(0.025, 0.05), amp: rng.sign() * rng.range(28, 56) * amp };
    for (let i = 0; i <= segN; i++) {
      const t = i / segN;
      const y = yA + (yB - yA) * t + a * Math.sin(t * Math.PI * f + ph) + spk.amp * Math.exp(-((t - spk.t0) ** 2) / (2 * spk.w * spk.w));
      pts.push([x0 + (x1 - x0) * t, clamp(y, 14, H - 14)]);
    }
    emit(pts, 2.1, 1.6);
  }
  // short accent zigzags in the thick of the band
  for (let q = 0; q < accents; q++) {
    const pts = [];
    const y0 = 100 + rng.range(-spread * 0.8, spread * 0.8);
    const xa = rng.range(60, 240), xb = rng.range(360, 540);
    const segN = 9;
    for (let i = 0; i <= segN; i++) {
      const t = i / segN;
      pts.push([xa + (xb - xa) * t, clamp(y0 + rng.range(-18, 18) + Math.sin(t * 8 + q * 1.7) * 10 * amp, 15, H - 15)]);
    }
    emit(pts, 2.0, 1.5);
  }
  return out.join('');
}

/* -------------------------------------------------------------------------- */
/*  3. grass / grass2: bushy sketchy tufts + fluffy seed heads                */
/* -------------------------------------------------------------------------- */
function makeGrass(variant = 0) {
  const rng = makeRng(variant === 0 ? 301 : 302);
  let out = '';
  const tufts = variant === 0
    ? [{ x: 58, n: 7, h: 88, lean: -6 }, { x: 146, n: 6, h: 70, lean: 8 }, { x: 202, n: 5, h: 56, lean: 8 }]
    : [{ x: 40, n: 5, h: 60, lean: -6 }, { x: 110, n: 7, h: 90, lean: 4 }, { x: 186, n: 7, h: 78, lean: 8 }];
  const heads = variant === 0
    ? [{ hx: 112, hy: 24, fx: 146, r: 14 }, { hx: 198, hy: 40, fx: 202, r: 10 }]
    : [{ hx: 70, hy: 22, fx: 110, r: 15 }, { hx: 164, hy: 36, fx: 186, r: 12 }];
  const baseY = 114;

  for (const tf of tufts) {
    for (let b = 0; b < tf.n; b++) {
      const sp = tf.n > 1 ? b / (tf.n - 1) - 0.5 : 0;
      const x0 = tf.x + sp * 20 + rng.range(-3, 3);
      const h = tf.h * rng.range(0.55, 1.02) * (1 - Math.abs(sp) * 0.3);
      let lean = tf.lean + sp * rng.range(44, 76) + rng.range(-6, 6);
      const tipX = clamp(x0 + lean, 8, 232);
      lean = tipX - x0;
      const bend = sp * 12 + rng.range(-5, 5);
      const ctrl = [x0 + lean * 0.38 + bend, baseY - h * 0.58];
      out += P(`M${n(x0)} ${n(baseY)}Q${n(ctrl[0])} ${n(ctrl[1])} ${n(tipX)} ${n(baseY - h)}`, 2.4);
      const o = rng.range(1.2, 2.4) * rng.sign();
      out += P(
        `M${n(x0 + o)} ${n(baseY)}Q${n(ctrl[0] + o * 1.2 + rng.range(-2, 2))} ${n(ctrl[1] + rng.range(-2, 2))} ${n(tipX + o * 0.6 + rng.range(-2, 2))} ${n(baseY - h + rng.range(-2, 2))}`,
        1.6
      );
    }
    // two outlined, pointed blades per tuft
    for (let k = 0; k < 2; k++) {
      const sp = rng.range(-0.42, 0.42);
      const x0 = tf.x + sp * 22 + rng.range(-2, 2);
      const h = tf.h * rng.range(0.6, 0.9);
      const tipX = clamp(x0 + tf.lean + sp * 70 + rng.range(-6, 6), 8, 232);
      const wdt = rng.range(3.2, 4.6);
      const tx = tipX, ty = baseY - h;
      const c1 = [x0 + (tx - x0) * 0.42 + wdt, baseY - h * 0.55];
      const c2 = [x0 + (tx - x0) * 0.42 - wdt, baseY - h * 0.55];
      out += P(`M${n(x0)} ${n(baseY)}Q${n(c1[0])} ${n(c1[1])} ${n(tx)} ${n(ty)}`, 1.9);
      out += P(`M${n(x0)} ${n(baseY)}Q${n(c2[0])} ${n(c2[1])} ${n(tx)} ${n(ty)}`, 1.9);
    }
    // ground zigzag scribble under the tuft
    let z = `M${n(tf.x - 24)} 115`;
    for (let k = 1; k <= 6; k++) {
      z += `L${n(tf.x - 24 + k * 8 + rng.range(-1.5, 1.5))} ${n(115 + (k % 2 ? -2.6 : 1.6) + rng.range(-0.8, 0.8))}`;
    }
    out += P(z, 1.5);
    let z2 = `M${n(tf.x - 16)} 117`;
    for (let k = 1; k <= 5; k++) {
      z2 += `L${n(tf.x - 16 + k * 7 + rng.range(-1.5, 1.5))} ${n(117 + (k % 2 ? 2.2 : -1.2) + rng.range(-0.6, 0.6))}`;
    }
    out += P(z2, 1.3);
  }

  // fluffy seed heads: tall curved stalk, starburst rays, forked tips, dots
  for (const hd of heads) {
    const stalkPts = [
      [hd.fx, baseY],
      [hd.fx + rng.range(-4, 4), (baseY + hd.hy) / 2 + 8],
      [hd.hx + rng.range(-2, 2), (baseY + hd.hy) / 2],
      [hd.hx, hd.hy + 4],
    ];
    out += P(smooth(stalkPts), 2.2);
    out += P(smooth(jitter(stalkPts, rng, 1.8)), 1.5);
    const raySegs = [], forkSegs = [], dotSegs = [];
    const nRays = 12;
    for (let k = 0; k < nRays; k++) {
      const a = (k / nRays) * Math.PI * 2 + rng.range(-0.12, 0.12);
      const r1 = hd.r * 0.35, r2 = hd.r * rng.range(0.85, 1.15);
      const p0 = [hd.hx + Math.cos(a) * r1, hd.hy + Math.sin(a) * r1];
      const p2 = [hd.hx + Math.cos(a) * r2, hd.hy + Math.sin(a) * r2];
      const pm = [hd.hx + Math.cos(a + 0.18) * r2 * 0.62, hd.hy + Math.sin(a + 0.18) * r2 * 0.62];
      raySegs.push(`M${n(p0[0])} ${n(p0[1])}Q${n(pm[0])} ${n(pm[1])} ${n(p2[0])} ${n(p2[1])}`);
      dotSegs.push(`M${n(p2[0])} ${n(p2[1])}l0.01 0`);
      if (k % 2 === 0) {
        const fl = hd.r * 0.3;
        forkSegs.push(`M${n(p2[0])} ${n(p2[1])}l${n(Math.cos(a + 0.55) * fl)} ${n(Math.sin(a + 0.55) * fl)}`);
        forkSegs.push(`M${n(p2[0])} ${n(p2[1])}l${n(Math.cos(a - 0.55) * fl)} ${n(Math.sin(a - 0.55) * fl)}`);
      }
    }
    out += P(raySegs.join(''), 1.5);
    out += P(forkSegs.join(''), 1.2);
    out += P(dotSegs.join(''), 3.0);
    out += `<circle cx="${n(hd.hx)}" cy="${n(hd.hy)}" r="2.6" stroke-width="1.8"/>`;
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  4. flower: sketchy hatched petals, hatched center, veined leaves          */
/* -------------------------------------------------------------------------- */
function makeFlower() {
  const rng = makeRng(303);
  let out = '';
  // stem (double stroke)
  const stem = [[63, 232], [58, 206], [63, 178], [58, 148], [61, 118]];
  out += P(smooth(jitter(stem, rng, 1.0)), 2.5);
  out += P(smooth(jitter(stem, rng, 1.8)), 1.7);

  // leaves: pointed outlines (2 passes) + midrib + side veins
  const leaf = (upper, lower, vein, sideVeins) => {
    out += P(smooth(jitter(upper, rng, 1.0)), 2.4);
    out += P(smooth(jitter(lower, rng, 1.0)), 2.4);
    out += P(smooth(jitter(upper, rng, 1.8)), 1.7);
    out += P(smooth(jitter(lower, rng, 1.8)), 1.7);
    out += P(smooth(vein), 1.4);
    out += P(segsD(sideVeins), 1.2);
  };
  leaf(
    [[61, 198], [46, 180], [28, 172], [13, 178]],
    [[61, 200], [48, 198], [30, 194], [13, 179]],
    [[59, 197], [40, 186], [17, 179]],
    [[50, 190, 44, 180], [42, 187, 36, 178], [34, 184, 28, 177], [46, 193, 40, 197], [34, 189, 28, 192]]
  );
  leaf(
    [[63, 166], [78, 150], [94, 146], [110, 152]],
    [[63, 168], [80, 170], [98, 166], [110, 153]],
    [[65, 166], [86, 158], [107, 152]],
    [[78, 160, 82, 150], [88, 157, 94, 147], [98, 154, 104, 149], [82, 164, 88, 168], [94, 160, 100, 163]]
  );

  // petals
  const cx = 60, cy = 86, petals = 9;
  for (let k = 0; k < petals; k++) {
    const a = (k / petals) * Math.PI * 2 + 0.18;
    const r0 = 12;
    const r1 = 46 + (k % 2) * 4 + rng.range(-2, 2);
    const wid = 8.5 + rng.range(-1.5, 2);
    const ca = Math.cos(a), sa = Math.sin(a), nx = -sa, ny = ca;
    const pt = (r, w) => [cx + ca * r + nx * w, cy + sa * r + ny * w];
    const outline = [
      pt(r0, 0), pt(r0 + (r1 - r0) * 0.34, wid), pt(r0 + (r1 - r0) * 0.72, wid * 0.85),
      pt(r1, rng.range(-1.5, 1.5)), pt(r0 + (r1 - r0) * 0.72, -wid * 0.85), pt(r0 + (r1 - r0) * 0.34, -wid),
    ];
    out += P(smooth(jitter(outline, rng, 1.0), true), 2.3);
    out += P(smooth(jitter(scalePts(outline, cx + ca * r1 * 0.55, cy + sa * r1 * 0.55, 1.02), rng, 1.6), true), 1.6);
    // inner hatch: midrib + two side ticks
    const v0 = pt(r0 + 5, 0), v1 = pt(r1 - 6, rng.range(-1, 1));
    out += P(`M${n(v0[0])} ${n(v0[1])}Q${n((v0[0] + v1[0]) / 2 + nx * rng.range(-1.5, 1.5))} ${n((v0[1] + v1[1]) / 2 + ny * rng.range(-1.5, 1.5))} ${n(v1[0])} ${n(v1[1])}`, 1.3);
    for (const sgn of [-1, 1]) {
      const a1 = pt(r0 + (r1 - r0) * 0.38, sgn * wid * 0.55);
      const a2 = pt(r0 + (r1 - r0) * 0.62, sgn * wid * 0.18);
      out += P(`M${n(a1[0])} ${n(a1[1])}L${n(a2[0])} ${n(a2[1])}`, 1.1);
    }
  }

  // hatched center: double outline + spiral + radial ticks + dots
  for (let pass = 0; pass < 2; pass++) {
    const circ = [];
    const rr = 14 - pass * 1.4;
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      const a = 0.4 + pass * 1.1 + t * Math.PI * 2 * (1.04 + pass * 0.03);
      circ.push([cx + Math.cos(a) * rr + rng.range(-0.9, 0.9), cy + Math.sin(a) * rr + rng.range(-0.9, 0.9)]);
    }
    out += P(smooth(circ), pass === 0 ? 2.3 : 1.6);
  }
  const spiral = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const a = t * Math.PI * 4.4 + 0.3;
    const rr = 1.5 + t * 10;
    spiral.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  out += P(smooth(spiral), 1.6);
  const ticks = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.4;
    const r1 = 4 + rng.range(0, 2), r2 = 11 + rng.range(-1, 1.5);
    ticks.push([cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, cx + Math.cos(a) * r2, cy + Math.sin(a) * r2]);
  }
  out += P(segsD(ticks), 1.1);
  for (const [dx, dy] of [[-3, -2], [3, 3], [1, -5]]) {
    out += `<circle cx="${cx + dx}" cy="${cy + dy}" r="1.1"/>`;
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  5. dove: sketchy dove in flight facing right, feathered wings             */
/* -------------------------------------------------------------------------- */
function makeDove() {
  const rng = makeRng(304);
  let out = '';
  const emit = (pts, closed, w1 = 2.4, w2 = 1.6) => {
    out += P(smooth(jitter(pts, rng, 1.1), closed), w1);
    out += P(smooth(jitter(pts, rng, 2.0), closed), w2);
  };

  // fanned tail (left)
  emit([[48, 103], [28, 99], [10, 105], [18, 112], [9, 121], [26, 120], [20, 128], [38, 124], [52, 115]], true);
  out += P(smooth([[44, 108], [26, 107], [14, 109]]), 1.3);
  out += P(smooth([[46, 113], [30, 116], [16, 121]]), 1.3);

  // body: tail base -> belly -> chest -> head -> back -> tail base
  const body = [
    [48, 104], [68, 111], [94, 118], [122, 117], [142, 109], [154, 97], [160, 86],
    [168, 79], [178, 81], [172, 90], [160, 99], [150, 107], [130, 106], [108, 100],
    [84, 98], [62, 100], [48, 103],
  ];
  emit(body, true, 2.5, 1.7);
  // beak
  emit([[177, 82], [194, 87], [178, 91]], false, 2.3, 1.6);
  // eye (double dab)
  out += `<circle cx="169" cy="84" r="1.8"/>`;
  out += `<path stroke-width="1.1" d="M166.6 82.2Q169 80.6 171.4 82.4"/>`;
  // belly feather ticks
  out += P(segsD([[88, 108, 94, 113], [98, 109, 104, 113], [108, 108, 114, 112]]), 1.2);

  // upper wing (raised, notched feathers)
  const wingUp = [
    [128, 102], [114, 74], [103, 44], [86, 14], [92, 43], [77, 33], [88, 58],
    [71, 53], [88, 74], [73, 78], [96, 94], [112, 106], [128, 102],
  ];
  emit(wingUp, true, 2.5, 1.7);
  // interior feather strokes
  out += P(smooth([[118, 92], [108, 68], [98, 48]]), 1.4);
  out += P(smooth([[108, 90], [98, 68], [88, 50]]), 1.4);
  out += P(smooth([[100, 92], [90, 76], [80, 62]]), 1.3);
  out += P(smooth([[122, 98], [114, 80], [106, 60]]), 1.2);

  // far wing (behind, right)
  const wingBack = [
    [138, 100], [147, 70], [159, 48], [170, 28], [164, 52], [173, 49],
    [158, 68], [167, 72], [150, 86], [138, 100],
  ];
  emit(wingBack, true, 2.4, 1.6);
  out += P(smooth([[146, 90], [154, 68], [162, 48]]), 1.3);
  out += P(smooth([[152, 86], [160, 68], [169, 54]]), 1.2);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  6. star: 4-point sparkle, double outline + inner hatch (inherits width)   */
/* -------------------------------------------------------------------------- */
function makeStar4() {
  const rng = makeRng(305);
  const cx = 36, cy = 36, R = 31, r = 7.5;
  let out = '';
  for (let pass = 0; pass < 2; pass++) {
    const pts = [];
    const rot = rng.range(-0.03, 0.03);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 - Math.PI / 2 + rot;
      const rad = k % 2 === 0
        ? R + rng.range(-1.6, 1.6) - pass * 0.7
        : r + rng.range(-0.8, 0.8) + pass * 0.7;
      pts.push([cx + Math.cos(a) * rad + rng.range(-0.8, 0.8), cy + Math.sin(a) * rad + rng.range(-0.8, 0.8)]);
    }
    // concave sparkle: quadratic segments with cusps at the inner points
    let d = `M${n(pts[0][0])} ${n(pts[0][1])}`;
    for (let k = 1; k <= 8; k++) {
      const p = pts[k % 8];
      const ctrl = pts[(k - 1 + 8) % 8];
      d += `Q${n(ctrl[0])} ${n(ctrl[1])} ${n(p[0])} ${n(p[1])}`;
    }
    out += `<path d="${d}Z"/>`;
  }
  // inner hatch ticks radiating from the middle
  const hatch = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + rng.range(-0.22, 0.22);
    const r1 = rng.range(4.5, 6.5), r2 = rng.range(13, 21);
    hatch.push(`M${n(cx + Math.cos(a) * r1)} ${n(cy + Math.sin(a) * r1)}L${n(cx + Math.cos(a) * r2)} ${n(cy + Math.sin(a) * r2)}`);
  }
  out += `<path d="${hatch.join('')}" stroke-width="2.2"/>`;
  return out;
}

/* -------------------------------------------------------------------------- */
/*  7. asterisk: 6 sketchy arms, double-stroked (main inherits CSS width)     */
/* -------------------------------------------------------------------------- */
function makeAsterisk() {
  const rng = makeRng(306);
  const cx = 34, cy = 34;
  let out = '';
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI + 0.12 + rng.range(-0.05, 0.05);
    const dx = Math.cos(a), dy = Math.sin(a);
    const nx = -dy, ny = dx;
    const L1 = rng.range(26, 30), L2 = rng.range(26, 30);
    const bend = rng.range(-3.5, 3.5);
    const p0 = [cx - dx * L1, cy - dy * L1];
    const pm = [cx + nx * bend, cy + ny * bend];
    const p1 = [cx + dx * L2, cy + dy * L2];
    out += `<path d="M${n(p0[0])} ${n(p0[1])}Q${n(pm[0])} ${n(pm[1])} ${n(p1[0])} ${n(p1[1])}"/>`;
    const off = rng.range(-1.8, 1.8);
    out += `<path stroke-width="3" d="M${n(p0[0] + nx * off + rng.range(-1, 1))} ${n(p0[1] + ny * off + rng.range(-1, 1))}Q${n(pm[0] + nx * (off + 1.4))} ${n(pm[1] + ny * (off + 1.4))} ${n(p1[0] + nx * off * 0.5 + rng.range(-1.5, 1.5))} ${n(p1[1] + ny * off * 0.5 + rng.range(-1.5, 1.5))}"/>`;
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  8. arrow: curly hand-drawn arrow pointing right-down                      */
/* -------------------------------------------------------------------------- */
function makeArrow() {
  const rng = makeRng(307);
  let out = '';
  const shaft = [[7, 32], [30, 16], [58, 13], [86, 26], [106, 46], [118, 72]];
  const head = [[94, 54], [108, 64], [120, 74], [113, 89], [98, 96]];
  out += P(smooth(jitter(shaft, rng, 1.1)), 2.6);
  out += P(smooth(jitter(shaft, rng, 2.2).map(([x, y], i) => [x + (i > 2 ? 1.6 : -0.6), y + (i > 2 ? -1.4 : 0.9)])), 1.8);
  out += P(smooth(jitter(head, rng, 0.9)), 2.6);
  out += P(smooth(jitter(head, rng, 1.8)), 1.8);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  9. underline: triple wobbly hand underline                                */
/* -------------------------------------------------------------------------- */
function makeUnderline() {
  const rng = makeRng(308);
  let out = '';
  const a = [[5, 11], [40, 9], [90, 11], [150, 12], [210, 9], [274, 11]];
  const b = [[16, 20], [70, 18], [130, 21], [190, 19], [258, 18]];
  const c = [[40, 26], [110, 25], [180, 27], [236, 25]];
  out += P(smooth(jitter(a, rng, 1.2)), 2.5);
  out += P(smooth(jitter(a, rng, 2.0)), 1.8);
  out += P(smooth(jitter(b, rng, 1.2)), 2.3);
  out += P(smooth(jitter(b, rng, 2.0)), 1.7);
  out += P(smooth(jitter(c, rng, 1.0)), 1.6);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  10. circle: double-looped hand ellipse                                    */
/* -------------------------------------------------------------------------- */
function makeCircle() {
  const rng = makeRng(309);
  let out = '';
  for (let pass = 0; pass < 2; pass++) {
    const pts = [];
    const steps = 44;
    const start = -2.2 + pass * 0.5 + rng.range(-0.1, 0.1);
    const turns = 1.1 + pass * 0.06;
    const rx = 110 - pass * 2.5, ry = 43 - pass * 1.5;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = start + t * Math.PI * 2 * turns;
      const wob = 1 + 0.035 * Math.sin(t * 9 + pass * 2) + 0.02 * Math.sin(t * 15 + pass);
      pts.push([
        124 + Math.cos(a) * rx * wob + rng.range(-1.5, 1.5) + (t - 0.5) * 5,
        52 + Math.sin(a) * ry * wob + rng.range(-1.5, 1.5) + (t - 0.5) * 3,
      ]);
    }
    out += P(smooth(pts), pass === 0 ? 2.5 : 1.8);
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  11. cloud: puffy closed cloud with belly hatch + inner curls              */
/* -------------------------------------------------------------------------- */
function makeCloud() {
  const rng = makeRng(310);
  let out = '';
  const pts = [
    [22, 86], [10, 80], [10, 66], [22, 58], [32, 46], [46, 42], [56, 28], [76, 20], [98, 24],
    [112, 36], [126, 24], [146, 18], [168, 26], [176, 42], [194, 46], [212, 58], [216, 74],
    [206, 86], [180, 90], [140, 88], [100, 92], [60, 90],
  ];
  out += P(smooth(jitter(pts, rng, 1.4), true), 2.5);
  out += P(smooth(jitter(pts, rng, 2.4), true), 1.8);
  // belly hatch
  const segs = [];
  for (let k = 0; k < 7; k++) {
    const x = 46 + k * 22 + rng.range(-4, 4);
    const y0 = 70 + rng.range(-3, 5), len = rng.range(8, 13);
    segs.push([x, y0, x + len * 0.55, y0 + len * 0.55]);
  }
  out += P(segsD(segs), 1.4);
  // inner curls
  out += P(smooth([[92, 48], [102, 39], [116, 43], [118, 53], [108, 57]]), 1.5);
  out += P(smooth([[142, 42], [154, 36], [166, 44], [162, 53]]), 1.5);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  12. sun: double-ring sun with curved double-stroked rays + inner swirl    */
/* -------------------------------------------------------------------------- */
function makeSun() {
  const rng = makeRng(311);
  const cx = 60, cy = 60;
  let out = '';
  for (let pass = 0; pass < 2; pass++) {
    const circ = [];
    const steps = 36;
    const r0 = 22 - pass * 1.2;
    const start = -1.9 + pass * 0.7;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = start + t * Math.PI * 2 * (1.06 + pass * 0.03);
      const rr = r0 * (1 + 0.04 * Math.sin(t * 8 + pass * 2));
      circ.push([cx + Math.cos(a) * rr + rng.range(-1, 1), cy + Math.sin(a) * rr + rng.range(-1, 1)]);
    }
    out += P(smooth(circ), pass === 0 ? 2.5 : 1.8);
  }
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + rng.range(-0.08, 0.08);
    const r1 = 31 + rng.range(-1.5, 1.5), r2 = 45 + rng.range(-4, 5);
    const ca = Math.cos(a), sa = Math.sin(a);
    const p1 = [cx + ca * r1, cy + sa * r1], p2 = [cx + ca * r2, cy + sa * r2];
    const nx = -sa, ny = ca, bend = rng.range(-2.5, 2.5);
    const mid = [(p1[0] + p2[0]) / 2 + nx * bend, (p1[1] + p2[1]) / 2 + ny * bend];
    out += P(`M${n(p1[0])} ${n(p1[1])}Q${n(mid[0])} ${n(mid[1])} ${n(p2[0])} ${n(p2[1])}`, 2.4);
    const o = rng.range(1.2, 2.4) * rng.sign();
    out += P(`M${n(p1[0] + nx * o)} ${n(p1[1] + ny * o)}L${n(p2[0] + nx * o * 0.6)} ${n(p2[1] + ny * o * 0.6)}`, 1.7);
  }
  const sw = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const a = t * Math.PI * 2.4 + 0.4;
    const rr = 3 + t * 10;
    sw.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  out += P(smooth(sw), 1.5);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  13. face: sketchy x-eyed smiley with cheek hatch                          */
/* -------------------------------------------------------------------------- */
function makeFace() {
  const rng = makeRng(312);
  let out = '';
  for (let pass = 0; pass < 2; pass++) {
    const circ = [];
    const steps = 40;
    const rx = 41 - pass * 1.5, ry = 39 - pass * 1.5;
    const start = -1.7 + pass * 0.9;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = start + t * Math.PI * 2 * (1.04 + pass * 0.025);
      circ.push([
        60 + Math.cos(a) * rx * (1 + 0.03 * Math.sin(t * 7 + pass)) + rng.range(-1.2, 1.2),
        60 + Math.sin(a) * ry * (1 + 0.03 * Math.cos(t * 6 + pass)) + rng.range(-1.2, 1.2),
      ]);
    }
    out += P(smooth(circ), pass === 0 ? 2.6 : 1.8);
  }
  // x eyes: two bold strokes each + a lighter echo
  const eye = (x, y, s) => {
    let d = '';
    d += P(smooth([[x - s, y - s + rng.range(-1, 1)], [x + rng.range(-1, 1), y + rng.range(-1, 1)], [x + s, y + s + rng.range(-1, 1)]]), 2.8);
    d += P(smooth([[x + s, y - s + rng.range(-1, 1)], [x + rng.range(-1, 1), y + rng.range(-1, 1)], [x - s, y + s + rng.range(-1, 1)]]), 2.8);
    d += P(smooth([[x - s + 1.5, y - s + 3], [x + s - 1.5, y + s - 1 + rng.range(-1, 1)]]), 1.7);
    d += P(smooth([[x + s - 1.5, y - s + 2], [x - s + 1.5, y + s + 1 + rng.range(-1, 1)]]), 1.7);
    return d;
  };
  out += eye(40, 50, 7);
  out += eye(80, 50, 7);
  // wavy mouth, double pass
  for (let pass = 0; pass < 2; pass++) {
    const mouth = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      mouth.push([32 + t * 56 + rng.range(-0.8, 0.8), 79 + Math.sin(t * Math.PI * 5 + 0.3) * 5 + rng.range(-0.8, 0.8)]);
    }
    out += P(smooth(mouth), pass === 0 ? 2.5 : 1.8);
  }
  // cheek hatch ticks
  const ticks = [];
  for (const bx of [25, 95]) {
    const dir = bx < 60 ? 1 : -1;
    for (let k = 0; k < 3; k++) {
      const x = bx + dir * k * 3, y = 67 + k * 4;
      ticks.push([x, y, x + dir * 4.5, y + 2.5]);
    }
  }
  out += P(segsD(ticks), 1.4);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  14. plane: sketchy paper plane with looping dotted trail                  */
/* -------------------------------------------------------------------------- */
function makePlane() {
  const rng = makeRng(313);
  const trail = [];
  const segY = (x) => 94 - (x - 8) * 0.28 + Math.sin((x - 8) * 0.07) * 14 * (1 - (x - 8) / 230);
  const loopX = 86, loopC = 7.5, loopB = 13;
  const loopEndX = loopX + 2 * Math.PI * loopC;
  for (let i = 0; i <= 22; i++) {
    const x = 8 + (i / 22) * (loopX - 8);
    trail.push([x, segY(x)]);
  }
  const yl = segY(loopX);
  for (let i = 1; i <= 26; i++) {
    const th = -Math.PI + (i / 26) * Math.PI * 2;
    trail.push([loopX + loopC * (th + Math.PI) - loopB * Math.sin(th), yl - loopB * (1 + Math.cos(th))]);
  }
  for (let i = 1; i <= 12; i++) {
    const x = loopEndX + (i / 12) * (164 - loopEndX);
    trail.push([x, yl - (x - loopEndX) * 0.45 + Math.sin(i * 0.7) * 1.2]);
  }
  // dotted trail: keep stroke-dasharray so the draw-on animation skips it
  let out = `<path d="${smooth(trail)}" stroke-dasharray="1 9" stroke-linecap="round"/>`;

  // paper plane: outline + folds, each double-stroked
  const outer = [[166, 54], [226, 39], [203, 97], [185, 70]];
  const fold1 = [[166, 54], [186, 70], [203, 97]];
  const fold2 = [[203, 97], [200, 68], [226, 39]];
  for (let pass = 0; pass < 2; pass++) {
    const w = pass === 0 ? 2.4 : 1.7;
    const j = pass === 0 ? 0.8 : 1.6;
    out += P(smooth(jitter(outer, rng, j), true), w);
    out += P(smooth(jitter(fold1, rng, j)), w);
    out += P(smooth(jitter(fold2, rng, j)), w);
  }
  // tiny hatch inside the wing
  out += P(segsD([[192, 58, 200, 66], [196, 55, 205, 64]]), 1.2);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  15. plus: tiny double-stroked sparkle                                     */
/* -------------------------------------------------------------------------- */
function makePlus() {
  let out = '';
  out += P(smooth([[18, 5], [18.6, 18], [17.6, 31]]), 3.2);
  out += P(smooth([[16.2, 7], [16.8, 18], [16.2, 29]]), 2.0);
  out += P(smooth([[5, 18.4], [18, 17.6], [31, 18.2]]), 3.2);
  out += P(smooth([[7, 20.2], [18, 19.6], [29, 20]]), 2.0);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  16. meadow: lush layered crayon meadow (wide, stretched full-width)       */
/* -------------------------------------------------------------------------- */
function makeMeadow() {
  const rng = makeRng(77);
  const W = 1200;
  const dOf = (arr) => arr.join('');
  const bladeD = (x0, y0, h, lean, bend) => {
    const tx = clamp(x0 + lean, 5, W - 5);
    const ty = Math.max(4, y0 - h);
    const mx = (x0 + tx) / 2 + bend, my = y0 - h * 0.58;
    return `M${n(x0)} ${n(y0)}Q${n(mx)} ${n(my)} ${n(tx)} ${n(ty)}`;
  };
  const droopD = (x0, y0, h, lean, droop) => {
    const ax = clamp(x0 + lean * 0.78, 6, W - 6), ay = Math.max(5, y0 - h);
    return `M${n(x0)} ${n(y0)}Q${n(x0 + lean * 0.2)} ${n(y0 - h * 0.64)} ${n(ax)} ${n(ay)}Q${n(ax + droop * 0.5)} ${n(ay - 1.5)} ${n(clamp(ax + droop, 4, W - 4))} ${n(ay + Math.abs(droop) * 0.46)}`;
  };

  const back = [], mid = [], front = [], echo = [], outline = [];
  const stems = [], rays = [], inner = [], forks = [], puffDots = [], midDots = [];
  const plumes = [], blooms = [], bloomDots = [], ground = [];

  // --- grass tufts: irregular clusters with varied depth, height and lean ---
  let x = 6;
  while (x < W - 8) {
    const gap = rng.chance(0.18) ? rng.range(30, 54) : rng.range(14, 30);
    const tx = clamp(x + rng.range(-6, 6), 6, W - 6);
    x += gap;
    const depth = rng.r();
    const nBlades = depth < 0.3 ? 3 + rng.int(0, 2) : 4 + rng.int(0, 3);
    const baseY = 116 + rng.range(-2, 2);
    const tuftH = depth < 0.3 ? rng.range(26, 52) : depth < 0.68 ? rng.range(46, 80) : rng.range(64, 108);
    const tuftW = rng.range(18, 40) * (0.7 + depth * 0.5);
    const tuftLean = rng.range(-14, 14);
    for (let b = 0; b < nBlades; b++) {
      const s = nBlades > 1 ? b / (nBlades - 1) - 0.5 : 0;
      const bx = clamp(tx + s * rng.range(8, 14) + rng.range(-2, 2), 5, W - 5);
      const h = tuftH * (0.62 + 0.44 * (1 - Math.abs(s) * 1.5)) * rng.range(0.86, 1.08);
      const lean = s * tuftW * 1.9 + tuftLean + rng.range(-7, 7);
      const bend = s * rng.range(10, 22) + rng.range(-5, 5);
      const d = bladeD(bx, baseY, h, lean, bend);
      if (depth < 0.3) back.push(d);
      else if (depth < 0.68) {
        mid.push(d);
        if (rng.chance(0.3)) echo.push(bladeD(bx + rng.range(-2, 2), baseY, h * 0.96, lean + rng.range(-3, 3), bend + rng.range(-4, 4)));
      } else {
        front.push(d);
        if (rng.chance(0.5)) echo.push(bladeD(bx + rng.range(-2.2, 2.2), baseY, h * rng.range(0.92, 1.04), lean + rng.range(-3, 3), bend + rng.range(-5, 5)));
        if (rng.chance(0.28)) {
          const wdt = rng.range(3, 4.6);
          outline.push(`M${n(bx + wdt * 0.5)} ${n(baseY)}Q${n(bx + lean * 0.5 + bend + wdt * 0.4)} ${n(baseY - h * 0.58)} ${n(clamp(bx + lean, 5, W - 5))} ${n(Math.max(4, baseY - h))}`);
        }
      }
    }
    // short filler blades tucked around the tuft base
    for (let f = 0; f < 2; f++) {
      if (rng.chance(0.6)) {
        const fx = clamp(tx + rng.range(-22, 22), 5, W - 5);
        (rng.chance(0.5) ? back : mid).push(bladeD(fx, 117, rng.range(10, 30), rng.range(-18, 18), rng.range(-6, 6)));
      }
    }
  }

  // --- tall drooping reed clumps ---
  for (const [rx, n2] of [[118, 3], [438, 4], [742, 3], [1038, 4]]) {
    for (let k = 0; k < n2; k++) {
      const bx = rx + rng.range(-16, 16);
      const h = rng.range(92, 112);
      const ln = rng.range(-20, 20);
      const dr = rng.sign() * rng.range(14, 30);
      front.push(droopD(bx, 117, h, ln, dr));
      if (k % 2 === 0) echo.push(droopD(bx + rng.range(-2, 2), 117, h * 0.95, ln + rng.range(-4, 4), dr + rng.range(-4, 4)));
    }
  }

  // --- wheat-like seed stalks ---
  const wheat = (x0, tx, ty, grains) => {
    stems.push(`M${n(x0)} 117Q${n((x0 + tx) / 2 + rng.range(-9, 9))} ${n((117 + ty) / 2 + 16)} ${n(tx)} ${n(ty)}`);
    const dx = tx - x0, dy = ty - 117;
    for (let i = 0; i < grains; i++) {
      const t = 0.64 + (i / (grains - 1)) * 0.32;
      const gx = x0 + dx * t, gy = 117 + dy * t;
      const side = i % 2 ? 1 : -1;
      const gl = 8 + (1 - t) * 5;
      plumes.push(`M${n(gx)} ${n(gy)}q${n(side * gl * 0.95)} ${n(-gl * 0.45)} ${n(side * gl * 0.72)} ${n(-gl * 1.1)}`);
    }
    plumes.push(`M${n(tx)} ${n(ty)}l${n(rng.range(-3, 3))} ${n(-10)}`);
    plumes.push(`M${n(tx)} ${n(ty)}l${n((dx > 0 ? 1 : -1) * rng.range(5, 9))} ${n(-7)}`);
  };
  wheat(212, 224, 22, 8);
  wheat(392, 378, 36, 7);
  wheat(598, 612, 18, 9);
  wheat(842, 834, 30, 8);
  wheat(946, 962, 40, 6);
  wheat(1128, 1114, 26, 8);

  // --- fern fronds ---
  const fern = (x0, tipX, tipY, side) => {
    const y0 = 117;
    const cx = (x0 + tipX) / 2 + side * 16, cy = (y0 + tipY) / 2 - 8;
    stems.push(`M${n(x0)} ${n(y0)}Q${n(cx)} ${n(cy)} ${n(tipX)} ${n(tipY)}`);
    const N = 9;
    for (let i = 1; i <= N; i++) {
      const t = i / (N + 1);
      const px = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t ** 2 * tipX;
      const py = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t ** 2 * tipY;
      const tx2 = 2 * (1 - t) * (cx - x0) + 2 * t * (tipX - cx);
      const ty2 = 2 * (1 - t) * (cy - y0) + 2 * t * (tipY - cy);
      const L = Math.hypot(tx2, ty2) || 1;
      const ux = tx2 / L, uy = ty2 / L, nx = -uy, ny = ux;
      const len = 19 * (1 - t * 0.72) + rng.range(-2, 2);
      for (const sg of [-1, 1]) {
        const ex = px + (sg * nx * 0.82 + ux * 0.5) * len;
        const ey = py + (sg * ny * 0.82 + uy * 0.5) * len;
        plumes.push(`M${n(px)} ${n(py)}Q${n((px + ex) / 2 - ux * 2)} ${n((py + ey) / 2 - uy * 2)} ${n(ex)} ${n(ey)}`);
      }
    }
  };
  fern(88, 62, 52, -1);
  fern(704, 730, 48, 1);

  // --- dandelion puffs (bigger, softer, with drifting seeds) ---
  const puffs = [
    { x: 62, hy: 38, r: 18 },
    { x: 300, hy: 26, r: 15 },
    { x: 512, hy: 42, r: 19 },
    { x: 664, hy: 22, r: 14 },
    { x: 884, hy: 34, r: 18 },
    { x: 1064, hy: 24, r: 15 },
    { x: 1172, hy: 46, r: 14 },
  ];
  for (const hd of puffs) {
    const hx = hd.x + rng.range(-5, 5), hy = hd.hy;
    const r = hd.r;
    const sx = hx + rng.range(-8, 8);
    stems.push(`M${n(sx)} 117Q${n(hx + rng.range(-10, 10))} ${n((117 + hy) / 2 + 8)} ${n(hx)} ${n(hy + r * 0.42)}`);
    const nOuter = 20 + rng.int(0, 4);
    for (let q = 0; q < nOuter; q++) {
      const a = (q / nOuter) * Math.PI * 2 + rng.range(-0.07, 0.07);
      const r1 = r * 0.24, r2 = r * rng.range(0.86, 1.08);
      const p0 = [hx + Math.cos(a) * r1, hy + Math.sin(a) * r1];
      const pm = [hx + Math.cos(a + 0.14) * (r1 + r2) * 0.52, hy + Math.sin(a + 0.14) * (r1 + r2) * 0.52];
      const p2 = [hx + Math.cos(a) * r2, hy + Math.sin(a) * r2];
      rays.push(`M${n(p0[0])} ${n(p0[1])}Q${n(pm[0])} ${n(pm[1])} ${n(p2[0])} ${n(p2[1])}`);
      puffDots.push(`M${n(p2[0])} ${n(p2[1])}l0.01 0`);
      if (q % 2 === 0) {
        const fl = r * 0.3;
        forks.push(`M${n(p2[0])} ${n(p2[1])}l${n(Math.cos(a + 0.62) * fl)} ${n(Math.sin(a + 0.62) * fl)}`);
        forks.push(`M${n(p2[0])} ${n(p2[1])}l${n(Math.cos(a - 0.62) * fl)} ${n(Math.sin(a - 0.62) * fl)}`);
      }
      if (q % 3 === 0) {
        const rm = r2 * rng.range(0.6, 0.72);
        midDots.push(`M${n(hx + Math.cos(a + 0.1) * rm)} ${n(hy + Math.sin(a + 0.1) * rm)}l0.01 0`);
      }
    }
    const nInner = 12 + rng.int(0, 3);
    for (let q = 0; q < nInner; q++) {
      const a = (q / nInner) * Math.PI * 2 + 0.2 + rng.range(-0.08, 0.08);
      const r1 = r * 0.2, r2 = r * rng.range(0.42, 0.56);
      inner.push(`M${n(hx + Math.cos(a) * r1)} ${n(hy + Math.sin(a) * r1)}Q${n(hx + Math.cos(a + 0.2) * (r1 + r2) * 0.5)} ${n(hy + Math.sin(a + 0.2) * (r1 + r2) * 0.5)} ${n(hx + Math.cos(a) * r2)} ${n(hy + Math.sin(a) * r2)}`);
    }
    puffDots.push(`M${n(hx)} ${n(hy)}l0.01 0`);
    // drifting seeds lifting off the puff
    if (rng.chance(0.6)) {
      const dx = hx + rng.range(20, 34) * rng.sign(), dy = hy - rng.range(14, 24);
      if (dy >= 8) {
        const hubY = dy - 6;
        puffDots.push(`M${n(dx)} ${n(dy)}l0.01 0`);
        forks.push(`M${n(dx)} ${n(dy)}l0 ${n(-5)}`);
        for (const da of [-0.9, -0.45, 0, 0.45, 0.9]) {
          forks.push(`M${n(dx)} ${n(hubY)}l${n(Math.sin(da) * 7)} ${n(-Math.cos(da) * 6.5)}`);
        }
      }
    }
  }

  // --- daisies + tiny dot wildflowers ---
  const daisy = (cx, cy, r, petals) => {
    for (let k = 0; k < petals; k++) {
      const a = (k / petals) * Math.PI * 2 + rng.range(-0.08, 0.08);
      const ca = Math.cos(a), sa = Math.sin(a), nx = -sa, ny = ca;
      const r0 = r * 0.3, r1 = r * rng.range(0.9, 1.08), wdt = r * 0.32;
      const p0 = [cx + ca * r0, cy + sa * r0];
      const p1 = [cx + ca * r1 + nx * rng.range(-0.8, 0.8), cy + sa * r1 + ny * rng.range(-0.8, 0.8)];
      const m1 = [cx + ca * (r0 + r1) * 0.5 + nx * wdt, cy + sa * (r0 + r1) * 0.5 + ny * wdt];
      const m2 = [cx + ca * (r0 + r1) * 0.5 - nx * wdt, cy + sa * (r0 + r1) * 0.5 - ny * wdt];
      blooms.push(`M${n(p0[0])} ${n(p0[1])}Q${n(m1[0])} ${n(m1[1])} ${n(p1[0])} ${n(p1[1])}Q${n(m2[0])} ${n(m2[1])} ${n(p0[0])} ${n(p0[1])}`);
    }
    bloomDots.push(`M${n(cx)} ${n(cy)}l0.01 0`);
  };
  for (const [dx, topY, r] of [[150, 62, 8], [352, 74, 7], [560, 58, 8], [806, 68, 7], [1002, 60, 8], [1150, 78, 7]]) {
    const hx = dx + rng.range(-6, 6);
    stems.push(`M${n(hx + rng.range(-7, 7))} 117Q${n(hx + rng.range(-5, 5))} ${n((117 + topY) / 2)} ${n(hx)} ${n(topY + r)}`);
    daisy(hx, topY, r, 6);
  }
  for (let k = 0; k < 26; k++) {
    const fx = rng.range(12, W - 12), fy = rng.range(62, 110);
    bloomDots.push(`M${n(fx)} ${n(fy)}l0.01 0`);
    if (rng.chance(0.4)) bloomDots.push(`M${n(fx + rng.range(-7, 7))} ${n(fy + rng.range(-5, 5))}l0.01 0`);
  }

  // --- clover leaves ---
  for (const [cx, cy, r] of [[262, 92, 5], [666, 96, 5.5], [936, 88, 5]]) {
    stems.push(`M${n(cx + 4)} 117Q${n(cx + 1)} ${n((117 + cy) / 2)} ${n(cx)} ${n(cy + r)}`);
    for (let k = 0; k < 3; k++) {
      const a = -Math.PI / 2 + (k * Math.PI * 2) / 3 + rng.range(-0.1, 0.1);
      const lx = cx + Math.cos(a) * r * 1.15, ly = cy + Math.sin(a) * r * 1.15;
      plumes.push(`M${n(lx + Math.cos(a) * r * 0.9)} ${n(ly + Math.sin(a) * r * 0.9)}a${n(r * 0.82)} ${n(r * 0.82)} 0 1 1 ${n(-Math.cos(a + 0.4) * r * 0.4)} ${n(-Math.sin(a + 0.4) * r * 0.4)}`);
    }
  }

  // --- ground scribble dashes ---
  for (let i = 0; i < 34; i++) {
    const gx = 14 + i * 35 + rng.range(-12, 12);
    const w = rng.range(12, 32);
    const gy = 116 + rng.range(-2, 2);
    ground.push(`M${n(gx)} ${n(gy)}q${n(w / 2)} ${n(rng.range(-4, 2))} ${n(w)} ${n(rng.range(-3, 2))}`);
  }

  let out = '';
  out += P(dOf(ground), 1.5);
  out += P(dOf(back), 1.4);
  out += P(dOf(mid), 1.8);
  out += P(dOf(echo), 1.3);
  out += P(dOf(front), 2.4);
  out += P(dOf(outline), 1.5);
  out += P(dOf(stems), 1.8);
  out += P(dOf(plumes), 1.4);
  out += P(dOf(inner), 1.1, 'mf-puff');
  out += P(dOf(rays), 1.4, 'mf-puff');
  out += P(dOf(forks), 1.0, 'mf-puff');
  out += P(dOf(midDots), 2.1, 'mf-fluff');
  out += P(dOf(puffDots), 2.6, 'mf-fluff');
  out += P(dOf(blooms), 1.8, 'mf-bloom');
  out += P(dOf(bloomDots), 2.8, 'mf-bloom');
  return out;
}

/* -------------------------------------------------------------------------- */
/*  17. scribble-figure: loose continuous contour scribble (Nurture cover)    */
/* -------------------------------------------------------------------------- */
function makeScribbleFigure() {
  const rng = makeRng(314);
  let out = '';
  const emit = (pts, closed, w1 = 2.6, w2 = 1.8) => {
    out += P(smooth(jitter(pts, rng, 2.2), closed), w1);
    out += P(smooth(jitter(rotatePts(pts, 200, 210, rng.range(-0.02, 0.02)), rng, 3.0), closed), w2);
  };
  // main cloaked figure contour (closed, multi-loop silhouette, wavy hem)
  emit([
    [185, 30], [222, 36], [238, 66], [232, 102], [208, 118], [184, 108], [168, 80],
    [226, 106], [272, 126], [308, 166], [332, 220], [340, 280], [322, 332], [292, 366],
    [262, 392], [222, 384], [196, 398], [158, 386], [132, 394], [112, 370], [118, 338],
    [98, 296], [86, 246], [92, 196], [112, 158], [138, 134], [160, 120],
    [164, 88], [170, 54],
  ], true);
  // big arm/drape loop crossing the body
  emit([[56, 232], [110, 196], [178, 180], [246, 182], [306, 206], [348, 248], [334, 292], [282, 304], [232, 284], [204, 246], [206, 204], [238, 176], [280, 166]]);
  // long diagonal sweep lower-left to upper-right
  emit([[60, 326], [118, 284], [186, 228], [250, 168], [300, 112], [330, 70]], false, 2.4, 1.7);
  // inner loop fold
  emit([[182, 170], [214, 212], [226, 262], [212, 306], [184, 332], [160, 314], [166, 272], [188, 240], [208, 232]], false, 2.2, 1.6);
  // outer echo loop over the head/back
  emit([[146, 42], [200, 10], [264, 22], [316, 66], [350, 130], [366, 206], [356, 274]], false, 2.4, 1.7);
  // low drape sweep
  emit([[56, 330], [110, 300], [170, 282], [232, 290], [288, 322], [336, 356]], false, 2.2, 1.6);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  18. dandelion: single fluffy dandelion with drifting seeds                */
/* -------------------------------------------------------------------------- */
function makeDandelion() {
  const rng = makeRng(315);
  let out = '';
  const hx = 66, hy = 70;
  // stem
  const stemPts = [[66, 214], [60, 184], [70, 152], [64, 120], [66, 98]];
  out += P(smooth(jitter(stemPts, rng, 1.1)), 2.5);
  out += P(smooth(jitter(stemPts, rng, 1.9)), 1.7);
  // little base tuft
  for (const [lx, ly] of [[44, 214], [50, 208], [82, 214], [78, 206]]) {
    const tipX = clamp(lx + (lx < 66 ? -10 : 12), 8, 132);
    out += P(`M${n(lx)} 214Q${n((lx + tipX) / 2 + rng.range(-2, 2))} 200 ${n(tipX)} ${ly - 12}`, 1.9);
  }
  // head center
  out += `<circle cx="${hx}" cy="${hy}" r="4.6" stroke-width="2.0"/>`;
  const raysOuter = [], forks = [], dots = [], raysInner = [];
  const nOuter = 26;
  for (let k = 0; k < nOuter; k++) {
    const a = (k / nOuter) * Math.PI * 2 + rng.range(-0.06, 0.06);
    const r1 = rng.range(8, 12), r2 = rng.range(36, 46);
    const p0 = [hx + Math.cos(a) * r1, hy + Math.sin(a) * r1];
    const p2 = [hx + Math.cos(a) * r2, hy + Math.sin(a) * r2];
    const pm = [hx + Math.cos(a + 0.12) * (r1 + r2) * 0.5, hy + Math.sin(a + 0.12) * (r1 + r2) * 0.5];
    raysOuter.push(`M${n(p0[0])} ${n(p0[1])}Q${n(pm[0])} ${n(pm[1])} ${n(p2[0])} ${n(p2[1])}`);
    dots.push(`M${n(p2[0])} ${n(p2[1])}l0.01 0`);
    if (k % 2 === 0) {
      const fl = 5.5;
      forks.push(`M${n(p2[0])} ${n(p2[1])}l${n(Math.cos(a + 0.5) * fl)} ${n(Math.sin(a + 0.5) * fl)}`);
      forks.push(`M${n(p2[0])} ${n(p2[1])}l${n(Math.cos(a - 0.5) * fl)} ${n(Math.sin(a - 0.5) * fl)}`);
    }
  }
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2 + 0.2 + rng.range(-0.08, 0.08);
    const r1 = rng.range(7, 10), r2 = rng.range(18, 26);
    raysInner.push(`M${n(hx + Math.cos(a) * r1)} ${n(hy + Math.sin(a) * r1)}Q${n(hx + Math.cos(a + 0.2) * (r1 + r2) * 0.5)} ${n(hy + Math.sin(a + 0.2) * (r1 + r2) * 0.5)} ${n(hx + Math.cos(a) * r2)} ${n(hy + Math.sin(a) * r2)}`);
  }
  out += P(raysInner.join(''), 1.2);
  out += P(raysOuter.join(''), 1.5);
  out += P(forks.join(''), 1.2);
  out += P(dots.join(''), 3.0);
  // drifting seeds (top right): seed dot, short stem, parachute hub with hairs
  for (const [sx, sy, s] of [[112, 48, 1], [128, 28, 0.9], [102, 16, 0.78]]) {
    const hubY = sy - 7 * s;
    out += `<circle cx="${sx}" cy="${sy}" r="${n(1.5 * s)}" stroke-width="1.6"/>`;
    out += P(`M${sx} ${sy}l0 ${n(-6 * s)}`, 1.2);
    for (const da of [-0.95, -0.5, 0, 0.5, 0.95]) {
      out += P(`M${sx} ${n(hubY)}l${n(Math.sin(da) * 8 * s)} ${n(-Math.cos(da) * 7 * s)}`, 1.1);
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  19. star5: sketchy five-point star with hatch fill                         */
/* -------------------------------------------------------------------------- */
function makeStar5() {
  const rng = makeRng(316);
  const cx = 40, cy = 42, R = 31, r = 13;
  let out = '';
  const base = [];
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + 0.07 + (k / 10) * Math.PI * 2;
    const rad = k % 2 === 0 ? R : r;
    base.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
  }
  const bowPath = (pts, bow, jit) => {
    const p = jitter(pts, rng, jit);
    let d = `M${n(p[0][0])} ${n(p[0][1])}`;
    for (let i = 1; i <= p.length; i++) {
      const a = p[(i - 1) % p.length], b = p[i % p.length];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const nx = -(b[1] - a[1]), ny = b[0] - a[0];
      const L = Math.hypot(nx, ny) || 1;
      const off = bow * (i % 2 ? 1 : -1) + rng.range(-0.8, 0.8);
      d += `Q${n(mx + (nx / L) * off)} ${n(my + (ny / L) * off)} ${n(b[0])} ${n(b[1])}`;
    }
    return d + 'Z';
  };
  out += P(bowPath(base, 1.1, 0.7), 3.2);
  out += P(bowPath(rotatePts(base, cx, cy, 0.03), 0.9, 1.1), 2.0);
  // hatch fill
  out += P(segsD(hatchPolygon(base, 38, 5.6, rng, { inset: 2.6, jitterY: 0.7, minLen: 2.5 })), 1.4);
  // tiny sparkles in the corners
  const sp = [];
  for (const [sx, sy, s] of [[11, 12, 3.2], [69, 68, 2.8]]) {
    sp.push(`M${sx - s} ${sy}L${sx + s} ${sy}M${sx} ${sy - s}L${sx} ${sy + s}`);
  }
  out += P(sp.join(''), 1.8);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  20. sprout: tiny two-leaf sprout                                          */
/* -------------------------------------------------------------------------- */
function makeSprout() {
  const rng = makeRng(317);
  let out = '';
  const stem = [[48, 93], [46, 79], [48, 66], [49, 56]];
  out += P(smooth(jitter(stem, rng, 1.0)), 2.6);
  out += P(smooth(jitter(stem, rng, 1.7)), 1.8);
  const emit = (pts, w) => {
    out += P(smooth(jitter(pts, rng, 0.9)), w);
  };
  // left leaf (two edges meeting at a pointed tip)
  emit([[48, 57], [38, 42], [24, 34], [11, 33]], 2.5);
  emit([[48, 59], [34, 58], [20, 48], [11, 34]], 2.5);
  emit([[48, 57], [38, 42], [24, 34], [11, 33]], 1.8);
  emit([[48, 59], [34, 58], [20, 48], [11, 34]], 1.8);
  emit([[46, 57], [32, 47], [17, 37]], 1.4);
  out += P(segsD([[36, 49, 34, 42], [30, 46, 31, 53], [41, 53, 39, 46]]), 1.2);
  // right leaf
  emit([[50, 57], [64, 37], [78, 26], [88, 27]], 2.5);
  emit([[50, 59], [66, 57], [82, 45], [88, 28]], 2.5);
  emit([[50, 57], [64, 37], [78, 26], [88, 27]], 1.8);
  emit([[50, 59], [66, 57], [82, 45], [88, 28]], 1.8);
  emit([[52, 57], [68, 44], [84, 32]], 1.4);
  out += P(segsD([[62, 48, 66, 41], [68, 46, 66, 53], [58, 52, 61, 45]]), 1.2);
  // ground scribble
  out += P(smooth([[30, 94], [40, 91], [48, 94], [58, 91], [68, 94]]), 1.6);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  21. cloud-sketch: lumpy puffy cloud with hatching and curls               */
/* -------------------------------------------------------------------------- */
function makeCloudSketch() {
  const rng = makeRng(318);
  let out = '';
  const pts = [
    [30, 100], [14, 92], [10, 76], [22, 64], [34, 60], [36, 44], [52, 32], [74, 32],
    [86, 40], [96, 24], [118, 14], [142, 18], [154, 34], [176, 28], [198, 36], [206, 52],
    [222, 58], [232, 74], [228, 92], [210, 102], [180, 98], [150, 104], [116, 100], [82, 106], [52, 102],
  ];
  out += P(smooth(jitter(pts, rng, 1.5), true), 2.5);
  out += P(smooth(jitter(scalePts(pts, 120, 60, 1.035, 2, -2), rng, 2.3), true), 1.8);
  // belly hatch
  const hatchSegs = [];
  for (let k = 0; k < 9; k++) {
    const x = 46 + k * 17 + rng.range(-4, 4);
    const y0 = 74 + rng.range(-4, 6) + Math.sin(k * 0.9) * 3;
    const len = rng.range(8, 14);
    hatchSegs.push([x, y0, x + len * 0.7, y0 + len * 0.45]);
  }
  out += P(segsD(hatchSegs), 1.4);
  // inner curls
  out += P(smooth([[98, 48], [108, 38], [124, 42], [126, 54], [114, 58]]), 1.5);
  out += P(smooth([[156, 48], [170, 42], [182, 50], [176, 60]]), 1.5);
  out += P(smooth([[64, 66], [74, 58], [86, 62]]), 1.4);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  22. spiral: small hand-drawn sun swirl with short rays                    */
/* -------------------------------------------------------------------------- */
function makeSpiral() {
  const rng = makeRng(319);
  const cx = 48, cy = 48;
  let out = '';
  for (let pass = 0; pass < 2; pass++) {
    const pts = [];
    const steps = 54;
    const turns = 2.55 + pass * 0.12;
    const start = 0.6 + pass * 0.5;
    const rmax = 32 - pass * 1.5;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = start + t * Math.PI * 2 * turns;
      const rr = 2.5 + t * (rmax - 2.5) + 0.9 * Math.sin(t * 13 + pass);
      pts.push([cx + Math.cos(a) * rr + rng.range(-0.6, 0.6), cy + Math.sin(a) * rr + rng.range(-0.6, 0.6)]);
    }
    out += P(smooth(pts), pass === 0 ? 2.5 : 1.7);
  }
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + rng.range(-0.1, 0.1);
    const r1 = 36 + rng.range(-1, 1), r2 = 40 + rng.range(-1.5, 2);
    const p1 = [cx + Math.cos(a) * r1, cy + Math.sin(a) * r1];
    const p2 = [cx + Math.cos(a) * r2, cy + Math.sin(a) * r2];
    out += P(`M${n(p1[0])} ${n(p1[1])}L${n(p2[0])} ${n(p2[1])}`, 2.0);
    if (k % 2 === 0) {
      const o = rng.range(1, 2) * rng.sign();
      out += P(`M${n(p1[0] - Math.sin(a) * o)} ${n(p1[1] + Math.cos(a) * o)}L${n(p2[0] - Math.sin(a) * o * 0.5)} ${n(p2[1] + Math.cos(a) * o * 0.5)}`, 1.4);
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  24. burst: spiky hand-drawn starburst / scribble bloom (sky projection)   */
/* -------------------------------------------------------------------------- */
function makeBurst() {
  const rng = makeRng(409);
  const cx = 120, cy = 120;
  let out = '';
  const spikes = 15;
  for (let k = 0; k < spikes; k++) {
    const a = (k / spikes) * Math.PI * 2 + rng.range(-0.12, 0.12);
    const rOut = rng.range(66, 108) * (k % 4 === 0 ? 1.02 : 0.88);
    const rIn = rng.range(3, 12);
    const px = -Math.sin(a), py = Math.cos(a);
    const wob = rng.range(-10, 10);
    for (let pass = 0; pass < 2; pass++) {
      const j = pass === 0 ? 0 : rng.range(2.5, 4.5);
      const pts = [
        [cx + Math.cos(a) * rIn + px * rng.range(-4, 4) + rng.range(-j, j), cy + Math.sin(a) * rIn + py * rng.range(-4, 4) + rng.range(-j, j)],
        [cx + Math.cos(a + 0.06) * rOut * 0.45 + px * (wob * 0.5) + rng.range(-j, j), cy + Math.sin(a + 0.06) * rOut * 0.45 + py * (wob * 0.5) + rng.range(-j, j)],
        [cx + Math.cos(a + 0.02) * rOut + px * wob + rng.range(-j, j), cy + Math.sin(a + 0.02) * rOut + py * wob + rng.range(-j, j)],
        [cx + Math.cos(a - 0.14) * rOut * 0.96 + px * (wob + 7) + rng.range(-j, j), cy + Math.sin(a - 0.14) * rOut * 0.96 + py * (wob + 7) + rng.range(-j, j)],
        [cx + Math.cos(a - 0.05) * rOut * 0.48 + px * (wob * 0.4 - 3) + rng.range(-j, j), cy + Math.sin(a - 0.05) * rOut * 0.48 + py * (wob * 0.4 - 3) + rng.range(-j, j)],
        [cx + Math.cos(a + 0.3) * rng.range(6, 16) + rng.range(-j, j), cy + Math.sin(a + 0.3) * rng.range(6, 16) + rng.range(-j, j)],
      ];
      out += P(smooth(pts), pass === 0 ? 2.5 : 1.7);
    }
  }
  // loose central tangle
  const loops = [
    [34, 22, 0.4, 0, 0], [28, 19, 1.5, 2, -1], [22, 26, -0.7, -1, 2],
  ];
  loops.forEach(([rx, ry, rot, ox, oy]) => {
    const pts = [];
    for (let i = 0; i < 18; i++) {
      const t = (i / 18) * Math.PI * 2;
      const rr = 1 + 0.1 * Math.sin(3 * t + rng.range(0, 6));
      const x = Math.cos(t) * rx * rr, y = Math.sin(t) * ry * rr;
      pts.push([cx + ox + x * Math.cos(rot) - y * Math.sin(rot) + rng.range(-1.4, 1.4), cy + oy + x * Math.sin(rot) + y * Math.cos(rot) + rng.range(-1.4, 1.4)]);
    }
    out += P(smooth(pts, true), 2.2);
  });
  // a few long crossing scratch lines
  for (let i = 0; i < 4; i++) {
    const a = rng.range(0, Math.PI), r = rng.range(80, 106);
    const dx = Math.cos(a) * r, dy = Math.sin(a) * r;
    out += P(smooth([[cx - dx + rng.range(-6, 6), cy - dy + rng.range(-6, 6)], [cx + rng.range(-8, 8), cy + rng.range(-8, 8)], [cx + dx + rng.range(-6, 6), cy + dy + rng.range(-6, 6)]]), 1.8);
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  25. compass: coordinate cross, tree-in-circle quadrant, N/E/S/W letters   */
/* -------------------------------------------------------------------------- */
function makeCompass() {
  const rng = makeRng(419);
  const cx = 110, cy = 110;
  let out = '';
  // crosshair axes (double pass)
  for (let pass = 0; pass < 2; pass++) {
    const j = pass === 0 ? 0 : 1.8;
    out += P(smooth([[cx + rng.range(-j, j), 14 + rng.range(-j, j)], [cx + rng.range(-j, j), 70 + rng.range(-j, j)], [cx + rng.range(-j, j), 150 + rng.range(-j, j)], [cx + rng.range(-j, j), 206 + rng.range(-j, j)]]), pass === 0 ? 2.2 : 1.5);
    out += P(smooth([[14 + rng.range(-j, j), cy + rng.range(-j, j)], [70 + rng.range(-j, j), cy + rng.range(-j, j)], [150 + rng.range(-j, j), cy + rng.range(-j, j)], [206 + rng.range(-j, j), cy + rng.range(-j, j)]]), pass === 0 ? 2.2 : 1.5);
  }
  // map ticks on the arms
  [[cx, 46], [cx, 174], [46, cy], [174, cy]].forEach(([tx, ty]) => {
    out += P(`M${tx - 5} ${ty}L${tx + 5} ${ty}`, 1.6);
  });
  // circle with a little scribbled tree in the top-right quadrant
  const ccx = 136, ccy = 84, cr = 25;
  for (let pass = 0; pass < 2; pass++) {
    const pts = [];
    for (let i = 0; i < 22; i++) {
      const t = (i / 22) * Math.PI * 2 * 1.04;
      pts.push([ccx + Math.cos(t) * cr * (1 + 0.03 * Math.sin(5 * t)) + rng.range(-1.2, 1.2), ccy + Math.sin(t) * cr + rng.range(-1.2, 1.2)]);
    }
    out += P(smooth(pts), pass === 0 ? 2.1 : 1.5);
  }
  // tree: trunk + scribbled crown
  out += P(smooth([[ccx - 1, ccy + 15], [ccx, ccy + 6], [ccx - 1, ccy - 2]]), 2.0);
  const crown = [];
  for (let i = 0; i < 16; i++) {
    const t = (i / 16) * Math.PI * 2;
    crown.push([ccx + Math.cos(t) * 11 + rng.range(-2.2, 2.2), ccy - 6 + Math.sin(t) * 9 + rng.range(-2.2, 2.2)]);
  }
  out += P(smooth(crown, true), 2.0);
  out += P(smooth(crown.slice(0, 9).map(([x, y]) => [x + rng.range(-2, 2), y + rng.range(-2, 2)])), 1.5);
  // hand-lettered N E S W (strokes)
  const L = (pts, w = 2.1) => P(segsD(pts), w);
  // N (top)
  out += L([[104, 9, 105, 23], [105, 9, 114, 23], [114, 9, 115, 23]]);
  // E (right)
  out += L([[196, 103, 209, 103], [196, 103, 197, 117], [197, 110, 207, 110], [197, 117, 209, 117]]);
  // S (bottom)
  out += P(smooth([[113, 197], [105, 195], [103, 200], [108, 204], [113, 207], [112, 213], [104, 214], [101, 211]]), 2.1);
  // W (left)
  out += L([[9, 103, 13, 117], [13, 117, 17, 108], [17, 108, 21, 117], [21, 117, 25, 103]]);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  26. burst-flowers: three dandelion-style scribble blooms on stems         */
/* -------------------------------------------------------------------------- */
function makeBurstFlowers() {
  const rng = makeRng(431);
  let out = '';
  // ground scribble
  out += P(smooth(jitter([[12, 228], [52, 225], [96, 229], [142, 225], [186, 229], [208, 226]], rng, 1.6)), 2.2);
  out += P(smooth(jitter([[30, 233], [78, 231], [126, 234], [172, 231], [198, 233]], rng, 1.4)), 1.5);
  const heads = [
    { x: 56, y: 92, r: 30, stem: [[60, 226], [52, 178], [64, 140], [56, 96]] },
    { x: 118, y: 56, r: 36, stem: [[114, 227], [120, 166], [112, 110], [118, 60]] },
    { x: 170, y: 118, r: 26, stem: [[166, 226], [176, 186], [166, 152], [170, 122]] },
  ];
  heads.forEach((h) => {
    // stem double pass
    out += P(smooth(jitter(h.stem, rng, 1.2)), 2.3);
    out += P(smooth(jitter(h.stem, rng, 2.6)), 1.5);
    // rays
    const rays = 18;
    for (let k = 0; k < rays; k++) {
      const a = (k / rays) * Math.PI * 2 + rng.range(-0.1, 0.1);
      const r0 = rng.range(2, 6);
      const r1 = h.r * rng.range(0.72, 1.08);
      const bend = rng.range(-0.16, 0.16);
      const p0 = [h.x + Math.cos(a) * r0, h.y + Math.sin(a) * r0];
      const p1 = [h.x + Math.cos(a + bend) * r1 * 0.55, h.y + Math.sin(a + bend) * r1 * 0.55];
      const p2 = [h.x + Math.cos(a) * r1, h.y + Math.sin(a) * r1];
      out += P(smooth([p0, p1, p2]), k % 3 === 0 ? 2.1 : 1.5);
      if (k % 4 === 0) out += P(smooth([p0, [p1[0] + rng.range(-2, 2), p1[1] + rng.range(-2, 2)], [p2[0] + rng.range(-3, 3), p2[1] + rng.range(-3, 3)]]), 1.3);
      if (k % 3 === 0) out += `<circle cx="${n(p2[0])}" cy="${n(p2[1])}" r="${n(rng.range(1.3, 2.1))}"/>`;
    }
    // tiny center loop
    out += P(smooth([[h.x - 3, h.y], [h.x, h.y - 3], [h.x + 3, h.y], [h.x, h.y + 3]], true), 1.8);
  });
  return out;
}

/* -------------------------------------------------------------------------- */
/*  27. cube: little hand-drawn box with an antenna and a scribble inside     */
/* -------------------------------------------------------------------------- */
function makeCube() {
  const rng = makeRng(443);
  let out = '';
  const A = [70, 102], B = [116, 126], C = [70, 150], D = [24, 126];
  const E = [70, 198], F = [24, 174], G = [116, 174];
  const line = (pts, w = 2.4) => P(smooth(jitter(pts, rng, 1.3)), w);
  // top face
  out += line([D, A, B, C, D], 2.4);
  out += line([D, A, B, C, D], 1.6);
  // left + right faces
  out += line([D, F, E, C], 2.4);
  out += line([C, E, G, B], 2.4);
  out += line([D, F, E, G, B], 1.6);
  // antenna
  out += line([[68, 140], [66, 84], [64, 24]], 2.4);
  out += line([[68, 140], [66, 84], [64, 24]], 1.5);
  out += P(smooth([[58, 26], [66, 22], [72, 28]], true), 1.9);
  // hatching on the left face
  for (let i = 0; i < 5; i++) {
    const t = 0.15 + i * 0.15;
    const x1 = D[0] + (F[0] - D[0]) * t + 8, y1 = D[1] + (F[1] - D[1]) * t + 6;
    out += P(`M${n(x1)} ${n(y1)}L${n(x1 + 22)} ${n(y1 + 12)}`, 1.2);
  }
  // scribbled spiral inside the right face
  const sx = 76, sy = 164;
  const sp = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const a = t * Math.PI * 4.4 + 0.4;
    const r = 2 + t * 13;
    sp.push([sx + Math.cos(a) * r + rng.range(-1.2, 1.2), sy + Math.sin(a) * r * 0.85 + rng.range(-1.2, 1.2)]);
  }
  out += P(smooth(sp), 2.0);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  28. grass-fg: lush foreground clump — blades, wheat, daisy, clover, fern  */
/* -------------------------------------------------------------------------- */
function makeGrassFg() {
  const rng = makeRng(521);
  const W = 360;
  const BASE = 236;
  let out = '';
  const main = [], echo = [], thin = [], dots = [], blooms = [], bloomDots = [];
  const blade = (x0, y0, h, lean, bend) => {
    const tx = clamp(x0 + lean, 6, W - 6);
    const ty = Math.max(6, y0 - h);
    const mx = (x0 + tx) / 2 + bend, my = y0 - h * 0.56;
    return `M${n(x0)} ${n(y0)}Q${n(mx)} ${n(my)} ${n(tx)} ${n(ty)}`;
  };
  const droop = (x0, y0, h, lean, droopX) => {
    const ax = clamp(x0 + lean * 0.78, 8, W - 8), ay = Math.max(6, y0 - h);
    return `M${n(x0)} ${n(y0)}Q${n(x0 + lean * 0.2)} ${n(y0 - h * 0.64)} ${n(ax)} ${n(ay)}Q${n(ax + droopX * 0.5)} ${n(ay - 1.5)} ${n(clamp(ax + droopX, 4, W - 4))} ${n(ay + Math.abs(droopX) * 0.46)}`;
  };

  const tufts = [
    { x: 128, n: 7, h: 150, w: 46, lean: -16 },
    { x: 176, n: 8, h: 186, w: 52, lean: 8 },
    { x: 224, n: 7, h: 158, w: 44, lean: 18 },
    { x: 92, n: 4, h: 92, w: 30, lean: -10 },
    { x: 272, n: 5, h: 104, w: 34, lean: 12 },
  ];
  for (const tf of tufts) {
    for (let b = 0; b < tf.n; b++) {
      const s = tf.n > 1 ? b / (tf.n - 1) - 0.5 : 0;
      const x0 = clamp(tf.x + s * 22 + rng.range(-4, 4), 8, W - 8);
      const h = tf.h * (0.62 + 0.42 * (1 - Math.abs(s) * 1.4)) * rng.range(0.86, 1.06);
      const lean = s * tf.w * 1.9 + tf.lean + rng.range(-7, 7);
      const bend = s * rng.range(16, 30) + rng.range(-6, 6);
      main.push(blade(x0, BASE, h, lean, bend));
      if (rng.chance(0.55)) echo.push(blade(x0 + rng.range(-2.5, 2.5), BASE, h * rng.range(0.92, 1.03), lean + rng.range(-4, 4), bend + rng.range(-5, 5)));
      if (rng.chance(0.3)) {
        const wdt = rng.range(4, 6.5);
        echo.push(`M${n(x0 + wdt * 0.6)} ${n(BASE)}Q${n(x0 + lean * 0.5 + bend + wdt * 0.4)} ${n(BASE - h * 0.56)} ${n(clamp(x0 + lean, 6, W - 6))} ${n(Math.max(6, BASE - h))}`);
      }
    }
  }
  // drooping reed tips
  for (const [x, h, ln, dr] of [[142, 214, -18, -26], [196, 228, 14, 30], [166, 204, -6, -20], [250, 148, 22, 24]]) {
    main.push(droop(x, BASE, h, ln, dr));
    echo.push(droop(x + 1.5, BASE, h * 0.97, ln + 2, dr + 2));
  }
  // short skirt blades along the base
  for (let k = 0; k < 16; k++) {
    const x0 = rng.range(8, W - 8);
    thin.push(blade(x0, BASE, rng.range(16, 46), rng.range(-20, 20), rng.range(-8, 8)));
  }

  // wheat / seed stalks
  const wheat = (x0, tx, ty, grains) => {
    thin.push(`M${n(x0)} ${BASE}Q${n((x0 + tx) / 2 + rng.range(-10, 10))} ${n((BASE + ty) / 2 + 20)} ${n(tx)} ${n(ty)}`);
    const dx = tx - x0, dy = ty - BASE;
    for (let i = 0; i < grains; i++) {
      const t = 0.62 + (i / (grains - 1)) * 0.34;
      const gx = x0 + dx * t, gy = BASE + dy * t;
      const side = i % 2 ? 1 : -1;
      const gl = 9 + (1 - t) * 6;
      thin.push(`M${n(gx)} ${n(gy)}q${n(side * gl * 0.9)} ${n(-gl * 0.5)} ${n(side * gl * 0.7)} ${n(-gl * 1.15)}`);
    }
    thin.push(`M${n(tx)} ${n(ty)}l${n(rng.range(-4, 4))} ${n(-12)}`);
    thin.push(`M${n(tx)} ${n(ty)}l${n((dx > 0 ? 1 : -1) * rng.range(6, 10))} ${n(-8)}`);
  };
  wheat(104, 90, 22, 9);

  // daisy
  const dcx = 62, dcy = 118, dr = 13;
  thin.push(`M${n(dcx + 10)} ${BASE}Q${n(dcx + 14)} ${n(180)} ${n(dcx + 2)} ${n(dcy + dr)}`);
  echo.push(`M${n(dcx + 13)} ${BASE}Q${n(dcx + 17)} ${n(180)} ${n(dcx + 4)} ${n(dcy + dr)}`);
  // stem leaf
  thin.push(`M${n(dcx + 11)} 192Q${n(dcx + 26)} 178 ${n(dcx + 36)} 180Q${n(dcx + 26)} 194 ${n(dcx + 12)} 198`);
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + rng.range(-0.08, 0.08);
    const ca = Math.cos(a), sa = Math.sin(a), nx = -sa, ny = ca;
    const r0 = dr * 0.3, r1 = dr * rng.range(0.92, 1.08), wdt = dr * 0.32;
    const p0 = [dcx + ca * r0, dcy + sa * r0];
    const p1 = [dcx + ca * r1 + nx * rng.range(-0.8, 0.8), dcy + sa * r1 + ny * rng.range(-0.8, 0.8)];
    const m1 = [dcx + ca * (r0 + r1) * 0.5 + nx * wdt, dcy + sa * (r0 + r1) * 0.5 + ny * wdt];
    const m2 = [dcx + ca * (r0 + r1) * 0.5 - nx * wdt, dcy + sa * (r0 + r1) * 0.5 - ny * wdt];
    blooms.push(`M${n(p0[0])} ${n(p0[1])}Q${n(m1[0])} ${n(m1[1])} ${n(p1[0])} ${n(p1[1])}Q${n(m2[0])} ${n(m2[1])} ${n(p0[0])} ${n(p0[1])}`);
  }
  dots.push(`M${n(dcx)} ${n(dcy)}l0.01 0`);

  // clover sprig
  const ccx = 304, ccy = 168, cr = 9;
  thin.push(`M${n(ccx + 4)} ${BASE}Q${n(ccx + 1)} ${n(204)} ${n(ccx)} ${n(ccy + cr)}`);
  for (let k = 0; k < 3; k++) {
    const a = -Math.PI / 2 + (k * Math.PI * 2) / 3 + rng.range(-0.1, 0.1);
    const lx = ccx + Math.cos(a) * cr * 1.1, ly = ccy + Math.sin(a) * cr * 1.1;
    thin.push(`M${n(lx + Math.cos(a) * cr * 0.85)} ${n(ly + Math.sin(a) * cr * 0.85)}a${n(cr * 0.86)} ${n(cr * 0.86)} 0 1 1 ${n(-Math.cos(a + 0.4) * cr * 0.4)} ${n(-Math.sin(a + 0.4) * cr * 0.4)}`);
  }

  // fern frond sweeping right
  const fx0 = 20, fy0 = BASE, ftx = 56, fty = 132;
  const fcx = (fx0 + ftx) / 2 - 14, fcy = (fy0 + fty) / 2 - 8;
  thin.push(`M${n(fx0)} ${n(fy0)}Q${n(fcx)} ${n(fcy)} ${n(ftx)} ${n(fty)}`);
  for (let i = 1; i <= 10; i++) {
    const t = i / 11;
    const px = (1 - t) ** 2 * fx0 + 2 * (1 - t) * t * fcx + t ** 2 * ftx;
    const py = (1 - t) ** 2 * fy0 + 2 * (1 - t) * t * fcy + t ** 2 * fty;
    const tx2 = 2 * (1 - t) * (fcx - fx0) + 2 * t * (ftx - fcx);
    const ty2 = 2 * (1 - t) * (fcy - fy0) + 2 * t * (fty - fcy);
    const L = Math.hypot(tx2, ty2) || 1;
    const ux = tx2 / L, uy = ty2 / L, nx = -uy, ny = ux;
    const len = 26 * (1 - t * 0.74) + rng.range(-2, 2);
    for (const sg of [-1, 1]) {
      const ex = px + (sg * nx * 0.82 + ux * 0.5) * len;
      const ey = py + (sg * ny * 0.82 + uy * 0.5) * len;
      thin.push(`M${n(px)} ${n(py)}Q${n((px + ex) / 2 - ux * 3)} ${n((py + ey) / 2 - uy * 3)} ${n(ex)} ${n(ey)}`);
    }
  }

  // ground scribble
  for (let i = 0; i < 8; i++) {
    const gx = 8 + i * 44 + rng.range(-8, 8);
    const w = rng.range(18, 34);
    thin.push(`M${n(gx)} 237q${n(w / 2)} ${n(rng.range(-4, 2))} ${n(w)} ${n(rng.range(-3, 2))}`);
  }

  out += P(main.join(''), 2.6);
  out += P(echo.join(''), 1.6);
  out += P(thin.join(''), 1.7);
  out += P(blooms.join(''), 1.9, 'mf-bloom');
  out += P(bloomDots.join(''), 2.8, 'mf-bloom');
  out += P(dots.join(''), 3.6);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  29. puff: tall dandelion seed head with drifting parachutes               */
/* -------------------------------------------------------------------------- */
function makePuff() {
  const rng = makeRng(541);
  const hx = 96, hy = 104;
  let out = '';
  // stem, double pass
  const stem = [[100, 290], [94, 248], [106, 206], [96, 162], [97, 128]];
  out += P(smooth(jitter(stem, rng, 1.1)), 2.6);
  out += P(smooth(jitter(stem, rng, 2.0)), 1.7);
  // bract leaves on stem
  out += P(`M90 224Q72 212 58 214Q72 228 92 232`, 1.8);
  out += P(`M104 190Q122 174 138 172Q126 190 106 198`, 1.8);
  // base leaves
  for (const [lx, dir] of [[86, -1], [112, 1]]) {
    const tipX = clamp(lx + dir * 38, 6, 194);
    out += P(`M${n(lx)} 290Q${n(lx + dir * 12)} 268 ${n(tipX)} ${n(268 - rng.range(0, 10))}`, 2.0);
    out += P(`M${n(lx)} 290Q${n(lx + dir * 20)} 280 ${n(tipX)} ${n(272 - rng.range(0, 8))}`, 1.6);
  }
  // head center: small core + ring of short inner hairs
  out += `<circle cx="${hx}" cy="${hy}" r="4.2" stroke-width="2.0"/>`;
  const raysOuter = [], raysInner = [], forks = [], dots = [], fluff = [];
  const R = 62;
  const nOuter = 28;
  for (let k = 0; k < nOuter; k++) {
    const a = (k / nOuter) * Math.PI * 2 + rng.range(-0.07, 0.07);
    const r1 = rng.range(11, 15);
    const r2 = R * (rng.chance(0.18) ? rng.range(0.62, 0.76) : rng.range(0.84, 1.08));
    const bend = rng.range(-0.16, 0.16);
    const p0 = [hx + Math.cos(a) * r1, hy + Math.sin(a) * r1];
    const pm = [hx + Math.cos(a + bend) * (r1 + r2) * 0.52, hy + Math.sin(a + bend) * (r1 + r2) * 0.52];
    const p2 = [hx + Math.cos(a) * r2, hy + Math.sin(a) * r2];
    raysOuter.push(`M${n(p0[0])} ${n(p0[1])}Q${n(pm[0])} ${n(pm[1])} ${n(p2[0])} ${n(p2[1])}`);
    dots.push(`M${n(p2[0])} ${n(p2[1])}l0.01 0`);
    const fl = rng.range(4.5, 7);
    forks.push(`M${n(p2[0])} ${n(p2[1])}l${n(Math.cos(a + 0.62) * fl)} ${n(Math.sin(a + 0.62) * fl)}`);
    forks.push(`M${n(p2[0])} ${n(p2[1])}l${n(Math.cos(a - 0.62) * fl)} ${n(Math.sin(a - 0.62) * fl)}`);
  }
  // scattered halo fluff dots for softness
  for (let k = 0; k < 20; k++) {
    const a = (k / 20) * Math.PI * 2 + rng.range(-0.2, 0.2);
    const rr = R * rng.range(0.76, 1.04);
    fluff.push(`M${n(hx + Math.cos(a) * rr)} ${n(hy + Math.sin(a) * rr)}l0.01 0`);
  }
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2 + 0.17 + rng.range(-0.1, 0.1);
    const r1 = rng.range(7, 10), r2 = rng.range(24, 34);
    raysInner.push(`M${n(hx + Math.cos(a) * r1)} ${n(hy + Math.sin(a) * r1)}Q${n(hx + Math.cos(a + 0.2) * (r1 + r2) * 0.5)} ${n(hy + Math.sin(a + 0.2) * (r1 + r2) * 0.5)} ${n(hx + Math.cos(a) * r2)} ${n(hy + Math.sin(a) * r2)}`);
  }
  out += P(raysInner.join(''), 1.1, 'mf-puff');
  out += P(raysOuter.join(''), 1.4, 'mf-puff');
  out += P(forks.join(''), 1.1, 'mf-puff');
  out += P(dots.join(''), 2.8, 'mf-fluff');
  out += P(fluff.join(''), 2.2, 'mf-fluff');
  // drifting seeds, top right
  for (const [sx, sy, s, rot] of [[150, 58, 1.05, -0.35], [172, 30, 0.86, -0.5], [128, 24, 0.72, -0.2]]) {
    const ca = Math.cos(rot), sa = Math.sin(rot);
    const tr = (dx, dy) => [sx + (dx * ca - dy * sa) * s, sy + (dx * sa + dy * ca) * s];
    out += `<circle cx="${n(sx)}" cy="${n(sy)}" r="${n(2.1 * s)}" stroke-width="1.8"/>`;
    const hub = tr(0, -9);
    out += P(`M${n(sx)} ${n(sy)}L${n(hub[0])} ${n(hub[1])}`, 1.4);
    for (const da of [-1.05, -0.7, -0.35, 0, 0.35, 0.7, 1.05]) {
      const e = tr(Math.sin(da) * 12, -9 - Math.cos(da) * 12);
      out += P(`M${n(hub[0])} ${n(hub[1])}L${n(e[0])} ${n(e[1])}`, 1.2);
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  30. daisy: small wildflower on a thin stem                                */
/* -------------------------------------------------------------------------- */
function makeDaisy() {
  const rng = makeRng(547);
  const cx = 46, cy = 40, R = 21;
  let out = '';
  // stem, double pass
  const stem = [[45, 127], [42, 104], [48, 82], [46, 60]];
  out += P(smooth(jitter(stem, rng, 1.0)), 2.3);
  out += P(smooth(jitter(stem, rng, 1.8)), 1.5);
  // leaves
  out += P(`M44 98Q28 86 12 88Q28 100 44 104`, 2.0);
  out += P(`M45 104Q30 96 16 100`, 1.4);
  out += P(`M47 84Q62 70 78 72Q64 86 47 90`, 2.0);
  out += P(`M48 90Q62 80 74 82`, 1.4);
  // petals
  const petals = [], petalEcho = [];
  const nP = 8;
  for (let k = 0; k < nP; k++) {
    const a = (k / nP) * Math.PI * 2 + rng.range(-0.07, 0.07);
    const ca = Math.cos(a), sa = Math.sin(a), nx = -sa, ny = ca;
    const r0 = R * 0.3, r1 = R * rng.range(0.9, 1.1), wdt = R * 0.33;
    const p0 = [cx + ca * r0, cy + sa * r0];
    const p1 = [cx + ca * r1 + nx * rng.range(-0.8, 0.8), cy + sa * r1 + ny * rng.range(-0.8, 0.8)];
    const m1 = [cx + ca * (r0 + r1) * 0.5 + nx * wdt, cy + sa * (r0 + r1) * 0.5 + ny * wdt];
    const m2 = [cx + ca * (r0 + r1) * 0.5 - nx * wdt, cy + sa * (r0 + r1) * 0.5 - ny * wdt];
    petals.push(`M${n(p0[0])} ${n(p0[1])}Q${n(m1[0])} ${n(m1[1])} ${n(p1[0])} ${n(p1[1])}Q${n(m2[0])} ${n(m2[1])} ${n(p0[0])} ${n(p0[1])}`);
    if (k % 2 === 0) {
      const v1 = [cx + ca * (r0 + 2), cy + sa * (r0 + 2)];
      const v2 = [cx + ca * (r1 - 4), cy + sa * (r1 - 4)];
      petalEcho.push(`M${n(v1[0])} ${n(v1[1])}L${n(v2[0])} ${n(v2[1])}`);
    }
  }
  // center: double ring + spiral
  for (let pass = 0; pass < 2; pass++) {
    const circ = [];
    const rr = 7.4 - pass * 1.2;
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const a = 0.4 + pass * 1.2 + t * Math.PI * 2 * 1.04;
      circ.push([cx + Math.cos(a) * rr + rng.range(-0.6, 0.6), cy + Math.sin(a) * rr + rng.range(-0.6, 0.6)]);
    }
    out += P(smooth(circ), pass === 0 ? 2.2 : 1.5);
  }
  const sw = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const a = t * Math.PI * 3.6 + 0.3;
    const rr = 0.8 + t * 4.2;
    sw.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  out += P(smooth(sw), 1.4);
  out += P(petals.join(''), 2.0, 'mf-bloom');
  out += P(petalEcho.join(''), 1.2, 'mf-bloom');
  return out;
}

/* -------------------------------------------------------------------------- */
/*  31. seed: single drifting dandelion seed with parachute                   */
/* -------------------------------------------------------------------------- */
function makeSeed() {
  const rng = makeRng(557);
  const sx = 30, sy = 64;
  let out = '';
  out += `<circle cx="${sx}" cy="${sy}" r="2.4" stroke-width="1.9"/>`;
  const hub = [30, 44];
  out += P(`M${sx} ${sy - 2}L${hub[0]} ${hub[1]}`, 1.5);
  const hairs = [], dots = [];
  for (const da of [-1.15, -0.78, -0.4, 0, 0.4, 0.78, 1.15]) {
    const ex = hub[0] + Math.sin(da) * 21, ey = hub[1] - Math.cos(da) * 21;
    const mx = hub[0] + Math.sin(da) * 10 + rng.range(-1.5, 1.5), my = hub[1] - Math.cos(da) * 10;
    hairs.push(`M${hub[0]} ${hub[1]}Q${n(mx)} ${n(my)} ${n(ex)} ${n(ey)}`);
  }
  for (const da of [-1.15, -0.4, 0.4, 1.15]) {
    dots.push(`M${n(hub[0] + Math.sin(da) * 22)} ${n(hub[1] - Math.cos(da) * 22)}l0.01 0`);
  }
  out += P(hairs.join(''), 1.5);
  out += P(dots.join(''), 3.0);
  out += P(`M8 36q10 -6 20 -2`, 1.3);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Assemble                                                                  */
/* -------------------------------------------------------------------------- */

// name -> { viewBox, body, filter options }
const specs = {
  orb: {
    viewBox: '0 0 400 400', body: makeOrb,
    f: { seed: 11, wobFreq: '0.03', wobScale: 3.4, roughFreq: 0.5, roughScale: 1.15, grain: 0.33 },
  },
  knot: {
    viewBox: '0 0 600 200', body: () => makeBand(111, { strokes: 3, sweeps: 4, amp: 1, spread: 34, accents: 3 }),
    f: { seed: 23, wobFreq: '0.03 0.05', wobScale: 3.2, roughFreq: 0.5, roughScale: 1.1, grain: 0.34 },
  },
  knot2: {
    viewBox: '0 0 600 200', body: () => makeBand(222, { strokes: 3, sweeps: 4, amp: 1.08, spread: 30, accents: 4 }),
    f: { seed: 37, wobFreq: '0.03 0.05', wobScale: 3.2, roughFreq: 0.5, roughScale: 1.1, grain: 0.34 },
  },
  'scribble-band': {
    viewBox: '0 0 600 200', body: () => makeBand(333, { strokes: 4, sweeps: 3, amp: 0.92, spread: 38, accents: 3 }),
    f: { seed: 41, wobFreq: '0.03 0.05', wobScale: 3.2, roughFreq: 0.5, roughScale: 1.1, grain: 0.34 },
  },
  grass: {
    viewBox: '0 0 240 120', body: () => makeGrass(0),
    f: { seed: 53, wobFreq: '0.04', wobScale: 2.6, roughFreq: 0.5, roughScale: 0.95, grain: 0.3 },
  },
  grass2: {
    viewBox: '0 0 240 120', body: () => makeGrass(1),
    f: { seed: 59, wobFreq: '0.04', wobScale: 2.6, roughFreq: 0.5, roughScale: 0.95, grain: 0.3 },
  },
  flower: {
    viewBox: '0 0 120 236', body: makeFlower,
    f: { seed: 61, wobFreq: '0.045', wobScale: 2.4, roughFreq: 0.55, roughScale: 0.9, grain: 0.29 },
  },
  dove: {
    viewBox: '0 0 200 140', body: makeDove,
    f: { seed: 67, wobFreq: '0.045', wobScale: 2.6, roughFreq: 0.55, roughScale: 0.95, grain: 0.3 },
  },
  star: {
    viewBox: '0 0 72 72', body: makeStar4,
    f: { seed: 71, wobFreq: '0.05', wobScale: 2.0, roughFreq: 0.45, roughScale: 0.8, grain: 0.26 },
  },
  asterisk: {
    viewBox: '0 0 68 68', body: makeAsterisk,
    f: { seed: 73, wobFreq: '0.05', wobScale: 1.8, roughFreq: 0.45, roughScale: 0.75, grain: 0.24 },
  },
  arrow: {
    viewBox: '0 0 128 96', body: makeArrow,
    f: { seed: 79, wobFreq: '0.04', wobScale: 2.6, roughFreq: 0.5, roughScale: 1.0, grain: 0.31 },
  },
  underline: {
    viewBox: '0 0 280 32', body: makeUnderline,
    f: { seed: 83, wobFreq: '0.03 0.08', wobScale: 2.4, roughFreq: 0.5, roughScale: 0.95, grain: 0.31 },
  },
  circle: {
    viewBox: '0 0 250 104', body: makeCircle,
    f: { seed: 89, wobFreq: '0.035', wobScale: 2.8, roughFreq: 0.5, roughScale: 1.0, grain: 0.31 },
  },
  cloud: {
    viewBox: '0 0 226 104', body: makeCloud,
    f: { seed: 97, wobFreq: '0.04', wobScale: 2.6, roughFreq: 0.5, roughScale: 0.95, grain: 0.3 },
  },
  'cloud-sketch': {
    viewBox: '0 0 240 130', body: makeCloudSketch,
    f: { seed: 101, wobFreq: '0.038', wobScale: 2.8, roughFreq: 0.5, roughScale: 1.0, grain: 0.31 },
  },
  sun: {
    viewBox: '0 0 120 120', body: makeSun,
    f: { seed: 103, wobFreq: '0.05', wobScale: 2.2, roughFreq: 0.55, roughScale: 0.9, grain: 0.28 },
  },
  face: {
    viewBox: '0 0 120 120', body: makeFace,
    f: { seed: 107, wobFreq: '0.05', wobScale: 2.4, roughFreq: 0.55, roughScale: 0.9, grain: 0.29 },
  },
  plane: {
    viewBox: '0 0 240 120', body: makePlane,
    f: { seed: 109, wobFreq: '0.05', wobScale: 2.2, roughFreq: 0.5, roughScale: 0.85, grain: 0.28 },
  },
  plus: {
    viewBox: '0 0 36 36', body: makePlus,
    f: { seed: 113, wobFreq: '0.06', wobScale: 1.6, roughFreq: 0.5, roughScale: 0.7, grain: 0.22 },
  },
  meadow: {
    viewBox: '0 0 1200 120', body: makeMeadow,
    f: { seed: 127, wobFreq: '0.022 0.05', wobScale: 3.4, roughFreq: 0.45, roughScale: 1.2, grain: 0.32 },
  },
  'scribble-figure': {
    viewBox: '0 0 400 420', body: makeScribbleFigure,
    f: { seed: 131, wobFreq: '0.028', wobScale: 3.4, roughFreq: 0.5, roughScale: 1.15, grain: 0.33 },
  },
  dandelion: {
    viewBox: '0 0 140 220', body: makeDandelion,
    f: { seed: 137, wobFreq: '0.05', wobScale: 2.2, roughFreq: 0.55, roughScale: 0.85, grain: 0.26 },
  },
  star5: {
    viewBox: '0 0 80 80', body: makeStar5,
    f: { seed: 139, wobFreq: '0.05', wobScale: 2.0, roughFreq: 0.5, roughScale: 0.85, grain: 0.27 },
  },
  sprout: {
    viewBox: '0 0 96 100', body: makeSprout,
    f: { seed: 149, wobFreq: '0.05', wobScale: 2.2, roughFreq: 0.55, roughScale: 0.85, grain: 0.27 },
  },
  spiral: {
    viewBox: '0 0 96 96', body: makeSpiral,
    f: { seed: 151, wobFreq: '0.055', wobScale: 1.9, roughFreq: 0.55, roughScale: 0.8, grain: 0.26 },
  },
  burst: {
    viewBox: '0 0 240 240', body: makeBurst,
    f: { seed: 157, wobFreq: '0.035', wobScale: 3.0, roughFreq: 0.5, roughScale: 1.05, grain: 0.3 },
  },
  compass: {
    viewBox: '0 0 220 220', body: makeCompass,
    f: { seed: 163, wobFreq: '0.04', wobScale: 2.2, roughFreq: 0.5, roughScale: 0.9, grain: 0.27 },
  },
  'burst-flowers': {
    viewBox: '0 0 220 240', body: makeBurstFlowers,
    f: { seed: 167, wobFreq: '0.04', wobScale: 2.4, roughFreq: 0.52, roughScale: 0.95, grain: 0.28 },
  },
  cube: {
    viewBox: '0 0 140 210', body: makeCube,
    f: { seed: 173, wobFreq: '0.045', wobScale: 2.2, roughFreq: 0.5, roughScale: 0.9, grain: 0.28 },
  },
  'grass-fg': {
    viewBox: '0 0 360 240', body: makeGrassFg,
    f: { seed: 181, wobFreq: '0.03 0.04', wobScale: 1.8, roughFreq: 0.5, roughScale: 0.8, grain: 0.24 },
  },
  puff: {
    viewBox: '0 0 200 300', body: makePuff,
    f: { seed: 191, wobFreq: '0.035 0.045', wobScale: 1.6, roughFreq: 0.52, roughScale: 0.72, grain: 0.24 },
  },
  daisy: {
    viewBox: '0 0 90 130', body: makeDaisy,
    f: { seed: 193, wobFreq: '0.045', wobScale: 1.5, roughFreq: 0.55, roughScale: 0.68, grain: 0.24 },
  },
  seed: {
    viewBox: '0 0 64 76', body: makeSeed,
    f: { seed: 197, wobFreq: '0.06', wobScale: 1.6, roughFreq: 0.55, roughScale: 0.75, grain: 0.24 },
  },
};

const doodles = {};
for (const [name, spec] of Object.entries(specs)) {
  const [x, y, w, h] = spec.viewBox.split(' ').map(Number);
  const content = spec.body();
  if (/NaN|undefined|Infinity/.test(content)) {
    throw new Error(`Doodle "${name}" contains invalid numbers`);
  }
  const body = crayonFilter(name, w, h, spec.f) + `<g filter="url(#cr-${name})">${content}</g>`;
  doodles[name] = { viewBox: spec.viewBox, body };
}

const file = `// Generated by scripts/gen-doodles.mjs — hand-drawn crayon/ink SVG doodles.
// Each entry: { viewBox, body }. Rendered inline so strokes can draw themselves in.
// Bodies include a per-doodle <filter id="cr-NAME"> + <g filter="url(#cr-NAME)"> wrapper.
export const DOODLES = ${JSON.stringify(doodles, null, 2)};
`;
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, file);

// Stats: path/element counts, bytes, filter ids
for (const [name, d] of Object.entries(doodles)) {
  const paths = (d.body.match(/<path /g) || []).length;
  const circles = (d.body.match(/<circle /g) || []).length;
  const ids = [...d.body.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
  console.log(
    `${name.padEnd(16)} ${String(paths).padStart(3)} paths ${String(circles).padStart(2)} circles  ${String(Math.round(d.body.length / 1024)).padStart(3)} KB  ${ids.join(',')}`
  );
}
console.log('Wrote', outFile, 'with', Object.keys(doodles).length, 'doodles');

/* -------------------------------------------------------------------------- */
/*  Optional preview sheet (scratch file)                                     */
/* -------------------------------------------------------------------------- */
if (process.argv.includes('--preview')) {
  const sizes = {
    orb: 300, knot: 600, knot2: 600, 'scribble-band': 600, grass: 300, grass2: 300,
    flower: 150, dove: 340, star: 110, asterisk: 110, arrow: 220, underline: 300,
    circle: 300, cloud: 300, 'cloud-sketch': 300, sun: 170, face: 170, plane: 300,
    plus: 70, meadow: 1320, 'scribble-figure': 300, dandelion: 190, star5: 140, sprout: 140, spiral: 140,
    'grass-fg': 360, puff: 220, daisy: 120, seed: 90,
  };
  const order = Object.keys(doodles);
  // Site-like stroke widths: star/asterisk inherit CSS widths (4 / 4.6), meadow 2.2
  const siteStroke = { star: 4, asterisk: 4.6, meadow: 2.2 };
  const svgTag = (name, extra = '') => {
    const d = doodles[name];
    return `<svg viewBox="${d.viewBox}" ${extra} fill="none" stroke="currentColor" stroke-width="${siteStroke[name] || 2.4}" stroke-linecap="round" stroke-linejoin="round">${d.body}</svg>`;
  };
  const cards = order
    .map((name) => `<div class="card" data-name="${name}" style="width:${sizes[name] || 280}px"><div class="lbl">${name}</div>${svgTag(name)}</div>`)
    .join('\n');
  const actual = (color) => `
    <div class="actual" style="color:${color}">
      <div class="a" style="width:34px">${svgTag('star')}<i>star 34</i></div>
      <div class="a" style="width:14px;color:#c98a1b">${svgTag('asterisk')}<i>asterisk 14</i></div>
      <div class="a" style="width:26px;color:#2c6a3a">${svgTag('asterisk')}<i>asterisk 26</i></div>
      <div class="a" style="width:66px">${svgTag('arrow')}<i>arrow 66</i></div>
      <div class="a" style="width:110px;color:#2c6a3a">${svgTag('flower')}<i>flower 110</i></div>
      <div class="a" style="width:216px">${svgTag('plane')}<i>plane 216</i></div>
      <div class="a" style="width:320px">${svgTag('orb')}<i>orb 320</i></div>
      <div class="a" style="width:420px">${svgTag('dove')}<i>dove 420</i></div>
      <div class="a" style="width:480px">${svgTag('knot2')}<i>knot2 480</i></div>
      <div class="a" style="width:96px">${svgTag('scribble-figure')}<i>figure 96</i></div>
      <div class="a" style="width:34px">${svgTag('star5')}<i>star5 34</i></div>
      <div class="a" style="width:44px">${svgTag('spiral')}<i>spiral 44</i></div>
      <div class="a" style="width:1320px">${svgTag('meadow', 'preserveAspectRatio="none" style="height:104px"')}<i>meadow 1320x104</i></div>
    </div>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Doodle preview</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;font-family:ui-monospace,Consolas,monospace;background:#f4efe2;color:#1c1a17}
  .band{padding:22px 28px 34px}
  .band.dark{background:#0b0b0c;color:#f4f0e6}
  h2{font-size:13px;letter-spacing:.16em;text-transform:uppercase;margin:0 0 16px;opacity:.6;font-weight:600}
  .grid{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start}
  .card{border:1px solid rgba(120,110,90,.28);border-radius:10px;padding:10px 12px 14px;background:rgba(255,255,255,.28)}
  .dark .card{border-color:rgba(255,255,255,.14);background:rgba(255,255,255,.03)}
  .lbl{font-size:11px;opacity:.55;margin-bottom:6px;letter-spacing:.04em}
  .card svg{display:block;width:100%;height:auto;overflow:visible}
  .actual{display:flex;flex-wrap:wrap;gap:26px;align-items:flex-end;padding:8px 0 4px}
  .actual .a{flex:none}
  .actual svg{display:block;width:100%;height:auto;overflow:visible}
  .actual i{display:block;font-style:normal;font-size:10px;opacity:.5;margin-top:4px}
</style></head><body>
<div class="band" data-band="paper"><h2>Paper — ink strokes</h2><div class="grid">${cards}</div></div>
<div class="band dark" data-band="dark"><h2>Night panel — white strokes</h2><div class="grid">${cards}</div></div>
<div class="band" data-band="actual-paper"><h2>Actual site sizes — paper</h2>${actual('#1c1a17')}</div>
<div class="band dark" data-band="actual-dark"><h2>Actual site sizes — night</h2>${actual('#f4f0e6')}</div>
<script>
  const q = new URLSearchParams(location.hash.slice(1));
  const view = q.get('view');
  const only = q.get('only');
  if (view) document.querySelectorAll('.band').forEach((b) => { if (b.dataset.band !== view) b.remove(); });
  if (only) { const set = new Set(only.split(',')); document.querySelectorAll('.card').forEach((c) => { if (!set.has(c.dataset.name)) c.remove(); }); }
</script>
</body></html>`;
  writeFileSync(previewFile, html);
  console.log('Wrote', previewFile);
}
