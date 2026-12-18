/* ==========================================================================
   Procedural Nurture Scroll-Trace Scribble Engine
   --------------------------------------------------------------------------
   1. initScribbleEngine():
      - First-iteration continuous seeded spine wire + chaotic margin knots
        (spiky star-knots, wild orbit loops, frantic thrash, radial starburst).
      - ZERO preview/ghost highlight ahead of your scroll.
      - Strictly reversible with scroll: stays drawn down to your current
        scroll depth, and cleanly undraws/undoes as you scroll back up.
      - When you pause scrolling, a seeded chaotic scribble loops right in
        place at the tip (draw -> boil -> unravel -> fresh variation).
   2. initHeroVoidScribble():
      - Continuous looping Look at the Sky spiky star-knot in the Hero void.
   ========================================================================== */

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSeed() {
  if (window.crypto && window.crypto.getRandomValues) {
    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    return buf[0] >>> 0;
  }
  return (Math.random() * 0xffffffff) >>> 0;
}

export function formatSeed(seed) {
  return '0x' + (seed >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 6);
}

const rand = (rng, min, max) => min + (max - min) * rng();
const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);

function computeStrokeLength(pts) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return total;
}

function genSpikyKnot(rng, cx, cy, scale) {
  const strokes = [];
  const spikes = 20 + Math.floor(rng() * 12);
  const pts = [[cx, cy - scale]];
  let angle = rand(rng, 0, Math.PI * 2);
  for (let i = 0; i < spikes; i++) {
    angle += Math.PI + rand(rng, -0.95, 0.95);
    const r = scale * rand(rng, 0.3, 1.1);
    pts.push([cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]);
  }
  pts.push([cx + rand(rng, -10, 10), cy + scale]);
  strokes.push({ pts, w: 1.05, alpha: 0.72, len: computeStrokeLength(pts) });
  return strokes;
}

function genOrbitLoops(rng, cx, cy, scale) {
  const pts = [[cx, cy - scale]];
  const orbits = 4 + Math.floor(rng() * 3);
  for (let o = 0; o < orbits; o++) {
    const rx = scale * rand(rng, 0.35, 1.05);
    const ry = scale * rand(rng, 0.3, 0.92);
    const rot = rand(rng, 0, Math.PI);
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const a0 = rand(rng, 0, Math.PI * 2);
    for (let i = 0; i <= 14; i++) {
      const t = a0 + (i / 14) * Math.PI * 2;
      const lx = Math.cos(t) * rx;
      const ly = Math.sin(t) * ry;
      pts.push([cx + lx * cr - ly * sr, cy + lx * sr + ly * cr]);
    }
  }
  pts.push([cx, cy + scale]);
  return [{ pts, w: 1.05, alpha: 0.7, smooth: true, len: computeStrokeLength(pts) }];
}

function genFranticThrash(rng, cx, cy, scale) {
  const pts = [];
  const steps = 34 + Math.floor(rng() * 16);
  for (let i = 0; i < steps; i++) {
    const u = i / steps;
    pts.push([
      cx + rand(rng, -scale * 0.9, scale * 0.9),
      cy - scale * 1.1 + u * scale * 2.2 + rand(rng, -scale * 0.35, scale * 0.35),
    ]);
  }
  return [{ pts, w: 1.0, alpha: 0.7, len: computeStrokeLength(pts) }];
}

function genStarburst(rng, cx, cy, scale) {
  const strokes = [];
  const rays = 16 + Math.floor(rng() * 10);
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2 + rand(rng, -0.15, 0.15);
    const r1 = scale * rand(rng, 0.05, 0.2);
    const r2 = scale * rand(rng, 0.5, 1.12);
    const pts = [
      [cx - Math.cos(a) * r1, cy - Math.sin(a) * r1],
      [cx + Math.cos(a) * r2, cy + Math.sin(a) * r2],
    ];
    strokes.push({ pts, w: 0.85, alpha: 0.65, len: computeStrokeLength(pts) });
  }
  return strokes;
}

const GENERATORS = { spiky: genSpikyKnot, orbits: genOrbitLoops, thrash: genFranticThrash, starburst: genStarburst };

function drawPartialStroke(ctx, st, frac, scrollY, boilFrame, boilAmp) {
  if (!st.pts || st.pts.length < 2 || frac <= 0.002) return;
  const target = st.len * clamp(frac, 0, 1);
  let acc = 0;

  ctx.beginPath();
  ctx.lineWidth = st.w;
  ctx.globalAlpha = st.alpha;

  const ptAt = (x, y, idx) => {
    const h1 = Math.sin(idx * 17.1 + boilFrame * 31.3) * 43758.5;
    const h2 = Math.cos(idx * 29.7 + boilFrame * 19.7) * 24634.6;
    return [
      x + ((h1 - Math.floor(h1)) - 0.5) * 2 * boilAmp,
      y - scrollY + ((h2 - Math.floor(h2)) - 0.5) * 2 * boilAmp,
    ];
  };

  const p0 = ptAt(st.pts[0][0], st.pts[0][1], 0);
  ctx.moveTo(p0[0], p0[1]);

  for (let i = 1; i < st.pts.length; i++) {
    const seg = Math.hypot(st.pts[i][0] - st.pts[i - 1][0], st.pts[i][1] - st.pts[i - 1][1]);
    if (acc + seg >= target) {
      const rem = seg > 0.001 ? (target - acc) / seg : 0;
      const pe = ptAt(
        st.pts[i - 1][0] + (st.pts[i][0] - st.pts[i - 1][0]) * rem,
        st.pts[i - 1][1] + (st.pts[i][1] - st.pts[i - 1][1]) * rem,
        i
      );
      ctx.lineTo(pe[0], pe[1]);
      break;
    }
    acc += seg;
    const pi = ptAt(st.pts[i][0], st.pts[i][1], i);
    ctx.lineTo(pi[0], pi[1]);
  }
  ctx.stroke();
}

export function initScribbleEngine({ onSeedChange } = {}) {
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const canvas = document.createElement('canvas');
  canvas.className = 'nurture-scribble-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) return { reseed: () => {}, getSeed: () => 0 };

  const urlSeed = new URLSearchParams(window.location.search).get('seed');
  let currentSeed =
    urlSeed && /^[0-9a-fA-Fx]+$/.test(urlSeed)
      ? parseInt(urlSeed.replace(/^0x/i, ''), 16) >>> 0
      : randomSeed();

  let vw = window.innerWidth;
  let vh = window.innerHeight;
  let docH = Math.max(document.documentElement.scrollHeight, vh);
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  let spinePts = [];
  let anchors = [];

  // Idle looping scribble right at the stopped scroll head
  let idleLoopPts = [];
  let idleLoopLen = 0;
  let idleLoopGen = 0;
  let idleTime = 0;
  const IDLE_DRAW = 1.1;
  const IDLE_HOLD = 2.15;
  const IDLE_UNRAVEL = 2.95;
  const IDLE_CYCLE = 3.1;

  function buildIdleLoop(seed, gen) {
    const rng = mulberry32((seed ^ Math.imul(gen + 1, 0x9e3779b9) ^ 0x85ebca6b) >>> 0);
    const pts = [];
    const spikes = 16 + Math.floor(rng() * 8);
    let ang = rand(rng, 0, Math.PI * 2);
    for (let i = 0; i < spikes; i++) {
      ang += Math.PI + rand(rng, -0.95, 0.95);
      const r = rand(rng, 10, 34);
      pts.push([Math.cos(ang) * r, Math.sin(ang) * r]);
    }
    idleLoopPts = pts;
    idleLoopLen = computeStrokeLength(pts);
  }

  function resizeCanvas() {
    vw = window.innerWidth;
    vh = window.innerHeight;
    docH = Math.max(document.documentElement.scrollHeight, vh);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    canvas.style.width = `${vw}px`;
    canvas.style.height = `${vh}px`;
  }

  function buildWorld(seed) {
    const rng = mulberry32(seed);
    const isMobile = vw < 768;
    const wrapWidth = Math.min(vw - 40, 1120);
    const outerGutter = Math.max(20, (vw - wrapWidth) * 0.5);
    const marginInset = isMobile ? 16 : clamp(outerGutter * 0.42, 24, 72);

    const anchorEls = Array.from(document.querySelectorAll('[data-scribble-anchor]'));
    const waypoints = [{ x: vw - marginInset, y: vh * 0.88 }];

    anchors = anchorEls.map((el, idx) => {
      const rect = el.getBoundingClientRect();
      const top = rect.top + (window.scrollY || 0);
      const height = rect.height || vh;
      const side = el.dataset.scribbleSide || (idx % 2 === 0 ? 'left' : 'right');
      const kind = el.dataset.scribbleAnchor || 'spiky';
      const yRatio = parseFloat(el.dataset.scribbleY || '0.46');

      const cx = (side === 'left' ? marginInset : vw - marginInset) + rand(rng, -8, 8);
      const cy = top + height * yRatio;
      const scale = isMobile ? 28 : clamp(outerGutter * 0.46, 38, 68);

      waypoints.push({ x: cx, y: cy });

      const gen = GENERATORS[kind] || genSpikyKnot;
      return {
        cx,
        cy,
        top,
        bottom: top + height,
        scale,
        strokes: gen(rng, cx, cy, scale),
      };
    });

    waypoints.push({ x: vw - marginInset, y: docH - 60 });

    spinePts = [];
    for (let w = 0; w < waypoints.length - 1; w++) {
      const a = waypoints[w];
      const b = waypoints[w + 1];
      const dist = Math.max(1, Math.abs(b.y - a.y));
      const steps = Math.max(12, Math.round(dist / 28));
      const phase = rand(rng, 0, Math.PI * 2);

      for (let i = 0; i < steps; i++) {
        const t = i / steps;
        const ease = t * t * (3 - 2 * t);
        const bx = a.x + (b.x - a.x) * ease;
        const by = a.y + (b.y - a.y) * t;
        const drift = Math.sin(t * Math.PI * 2 + phase) * (isMobile ? 6 : 16) * Math.sin(t * Math.PI);
        const tremor = rand(rng, -2.8, 2.8);
        spinePts.push([bx + drift + tremor, by]);
      }
    }
    spinePts.push([waypoints[waypoints.length - 1].x, docH - 60]);
  }

  function sampleSpineX(docY) {
    if (spinePts.length < 2) return vw - 40;
    let lo = 0;
    let hi = spinePts.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (spinePts[mid][1] <= docY) lo = mid;
      else hi = mid;
    }
    const a = spinePts[lo];
    const b = spinePts[hi];
    const span = b[1] - a[1];
    const t = span > 0.001 ? clamp((docY - a[1]) / span, 0, 1) : 0;
    return a[0] + (b[0] - a[0]) * t;
  }

  const scrollState = {
    smoothY: window.scrollY || 0,
    lastRawY: window.scrollY || 0,
    idleBlend: 0,
    stoppedTimer: 0,
  };

  let rafId = 0;
  let lastNow = performance.now();
  let boilClock = 0;
  let boilFrame = 0;

  function drawIdleLoopAt(cx, sy) {
    if (idleLoopPts.length < 2 || scrollState.idleBlend <= 0.02) return;

    let head = 1;
    let tail = 0;
    if (idleTime < IDLE_DRAW) {
      head = 1 - Math.pow(1 - clamp(idleTime / IDLE_DRAW, 0, 1), 2);
    } else if (idleTime < IDLE_HOLD) {
      head = 1;
      tail = 0;
    } else if (idleTime < IDLE_UNRAVEL) {
      tail = Math.pow(clamp((idleTime - IDLE_HOLD) / (IDLE_UNRAVEL - IDLE_HOLD), 0, 1), 1.7);
    } else {
      return;
    }

    const startDist = idleLoopLen * tail;
    const endDist = idleLoopLen * head;
    if (endDist - startDist <= 1) return;

    ctx.beginPath();
    ctx.lineWidth = 1.05;
    ctx.globalAlpha = 0.72 * scrollState.idleBlend;

    let acc = 0;
    let down = false;
    for (let i = 1; i < idleLoopPts.length; i++) {
      const ax = cx + idleLoopPts[i - 1][0];
      const ay = sy + idleLoopPts[i - 1][1];
      const bx = cx + idleLoopPts[i][0];
      const by = sy + idleLoopPts[i][1];
      const seg = Math.hypot(bx - ax, by - ay);
      const s0 = acc;
      const s1 = acc + seg;
      acc = s1;

      if (s1 < startDist) continue;
      if (s0 > endDist) break;

      const t0 = seg > 0.001 ? clamp((startDist - s0) / seg, 0, 1) : 0;
      const t1 = seg > 0.001 ? clamp((endDist - s0) / seg, 0, 1) : 1;

      const b1 = Math.sin(i * 19.1 + boilFrame * 8.3) * 1.1;
      const b2 = Math.cos(i * 27.3 + boilFrame * 6.1) * 1.1;

      if (!down) {
        ctx.moveTo(ax + (bx - ax) * t0 + b1, ay + (by - ay) * t0 + b2);
        down = true;
      }
      ctx.lineTo(ax + (bx - ax) * t1 - b2, ay + (by - ay) * t1 + b1);
    }
    ctx.stroke();
  }

  function tick(now) {
    rafId = window.requestAnimationFrame(tick);
    const dt = Math.min((now - lastNow) / 1000, 0.05);
    lastNow = now;

    boilClock += dt;
    if (boilClock >= 0.098) {
      boilClock = 0;
      boilFrame = (boilFrame + 1) % 6;
    }

    const rawY = window.scrollY || 0;
    const moving = Math.abs(rawY - scrollState.lastRawY) > 0.4;
    scrollState.lastRawY = rawY;

    // Smooth reversible scroll tracking (scroll down draws; scroll up undoes!)
    scrollState.smoothY += (rawY - scrollState.smoothY) * (1 - Math.exp(-10 * dt));
    const scrollY = scrollState.smoothY;
    const tipDocY = scrollY + vh * 0.56;

    // Only activate the in-place looping scribble once the user has scrolled past the Hero and stopped
    const pastHero = scrollY > vh * 0.25;
    if (!moving && pastHero) {
      scrollState.stoppedTimer += dt;
      if (scrollState.stoppedTimer > 0.14) {
        scrollState.idleBlend = Math.min(1, scrollState.idleBlend + dt * 4);
        idleTime += dt;
        if (idleTime >= IDLE_CYCLE) {
          idleTime = 0;
          idleLoopGen += 1;
          buildIdleLoop(currentSeed, idleLoopGen);
        }
      }
    } else {
      scrollState.stoppedTimer = 0;
      scrollState.idleBlend = Math.max(0, scrollState.idleBlend - dt * 5);
      if (scrollState.idleBlend === 0) idleTime = 0;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);
    if (scrollY < 10) return; // Keep Hero uncluttered — Hero has its own looping void scribble

    ctx.strokeStyle = '#ffffff';
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 6;
    ctx.lineCap = 'butt';

    // 1. Reversible continuous spine wire drawn STRICTLY up to tipDocY (NO preview line ahead!)
    if (spinePts.length > 1) {
      ctx.beginPath();
      ctx.lineWidth = 1.05;
      ctx.globalAlpha = 0.68;
      let started = false;
      for (let i = 0; i < spinePts.length; i++) {
        const [x, y] = spinePts[i];
        if (y > tipDocY) {
          // Interpolate exact tip endpoint so drawing/undoing is silky smooth
          if (i > 0 && started) {
            const [px, py] = spinePts[i - 1];
            const span = y - py;
            const frac = span > 0.001 ? clamp((tipDocY - py) / span, 0, 1) : 0;
            ctx.lineTo(px + (x - px) * frac, tipDocY - scrollY);
          }
          break;
        }
        const sy = y - scrollY;
        if (sy < -80 || sy > vh + 80) continue;
        const jit = Math.sin(i * 15.7 + boilFrame * 3.7) * 0.85;
        if (!started) {
          ctx.moveTo(x + jit, sy);
          started = true;
        } else {
          ctx.lineTo(x + jit, sy);
        }
      }
      ctx.stroke();
    }

    // 2. Reversible margin anchor knots (stay drawn below scroll tip, undo cleanly when scrolling up!)
    for (const a of anchors) {
      if (a.cy + a.scale * 2.2 < scrollY || a.cy - a.scale * 2.2 > scrollY + vh) continue;
      const startY = a.cy - a.scale * 1.4;
      const endY = a.cy + a.scale * 1.1;
      const frac = clamp((tipDocY - startY) / Math.max(80, endY - startY), 0, 1);
      if (frac <= 0.002) continue;
      for (const st of a.strokes) {
        drawPartialStroke(ctx, st, frac, scrollY, boilFrame, 0.9);
      }
    }

    // 3. Continuous looping scribble right at the tip whenever the user stops scrolling
    if (pastHero) {
      const headX = sampleSpineX(tipDocY);
      const headScreenY = tipDocY - scrollY;
      drawIdleLoopAt(headX, headScreenY);
    }
  }

  function rebuild() {
    resizeCanvas();
    buildWorld(currentSeed);
    buildIdleLoop(currentSeed, idleLoopGen);
  }

  function reseed(nextSeed) {
    currentSeed = (nextSeed != null ? nextSeed : randomSeed()) >>> 0;
    idleLoopGen = 0;
    idleTime = 0;
    buildWorld(currentSeed);
    buildIdleLoop(currentSeed, 0);
    if (onSeedChange) onSeedChange(currentSeed, formatSeed(currentSeed));
  }

  rebuild();
  let resizeTimer = 0;
  window.addEventListener(
    'resize',
    () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(rebuild, 120);
    },
    { passive: true }
  );
  window.addEventListener('load', rebuild, { once: true });

  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => {
      const nextH = Math.max(document.documentElement.scrollHeight, window.innerHeight);
      if (Math.abs(nextH - docH) > 40) rebuild();
    });
    ro.observe(document.body);
  }

  if (onSeedChange) onSeedChange(currentSeed, formatSeed(currentSeed));
  if (!prefersReduced) {
    rafId = window.requestAnimationFrame(tick);
  }

  return {
    reseed,
    getSeed: () => currentSeed,
    destroy: () => {
      window.cancelAnimationFrame(rafId);
      canvas.remove();
    },
  };
}

/* ==========================================================================
   Hero Void Procedural Scribble (Look at the Sky right-margin centerpiece)
   --------------------------------------------------------------------------
   Renders a seeded chaotic angular star-knot & vertical trembling wire inside
   the open black void beside the Hero sky portal. Draws in stroke-by-stroke
   on load / re-seed, breathes with ~10fps Nurture hand-drawn boil, and
   responds subtly to pointer hover.
   ========================================================================== */
export function initHeroVoidScribble(canvas, { initialSeed = 0x4a9c12, onClickReseed } = {}) {
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let seed = initialSeed >>> 0;
  let loopGen = 0;
  let w = 280;
  let h = 420;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  let strokes = [];
  // Continuous loop timeline (seconds): 0..1.35 draw in, 1.35..3.05 breathe, 3.05..4.05 unravel, 4.20 next variation
  const DRAW_DUR = 1.35;
  const HOLD_END = 3.05;
  const UNRAVEL_END = 4.05;
  const CYCLE_DUR = 4.22;
  let cycleTime = prefersReduced ? DRAW_DUR : 0;
  let isVisible = true;
  const pointer = { x: -999, y: -999, active: false };

  function strokeLen(pts) {
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    }
    return total;
  }

  function buildGeometry(s) {
    const rng = mulberry32((s ^ Math.imul(loopGen + 1, 0x9e3779b9) ^ 0x27d4eb2d) >>> 0);
    const cx = w * 0.52;
    const cy = h * 0.45;
    const scale = Math.min(w * 0.41, h * 0.34);

    strokes = [];

    // 1. Continuous trembling vertical wire entering from top, knotting in center, exiting bottom
    const mainPts = [];
    const topSteps = 10;
    const topX = cx + rand(rng, -w * 0.14, w * 0.14);
    for (let i = 0; i <= topSteps; i++) {
      const t = i / topSteps;
      const x = topX + (cx - topX) * t + rand(rng, -4, 4);
      const y = t * (cy - scale * 0.85);
      mainPts.push([x, y]);
    }

    // Chaotic sharp-angled spiky star-knot (Look at the Sky reference)
    const spikes = 28 + Math.floor(rng() * 14);
    let angle = rand(rng, 0, Math.PI * 2);
    for (let i = 0; i < spikes; i++) {
      angle += Math.PI + rand(rng, -0.92, 0.92);
      const r = scale * rand(rng, 0.34, 1.12) * (i % 5 === 0 ? 1.18 : 0.96);
      const px = cx + Math.cos(angle) * r * rand(rng, 0.78, 1.12);
      const py = cy + Math.sin(angle) * r * rand(rng, 0.82, 1.16);
      mainPts.push([px, py]);

      if (rng() < 0.32) {
        mainPts.push([cx + rand(rng, -scale * 0.24, scale * 0.24), cy + rand(rng, -scale * 0.28, scale * 0.28)]);
      }
    }

    // Exit wire descending gently toward the bottom of the void
    const botSteps = 10;
    const botX = cx + rand(rng, -w * 0.18, w * 0.2);
    for (let i = 1; i <= botSteps; i++) {
      const t = i / botSteps;
      const x = cx + (botX - cx) * t + Math.sin(t * Math.PI) * rand(rng, -10, 10) + rand(rng, -3, 3);
      const y = cy + scale * 0.78 + t * (h - (cy + scale * 0.78));
      mainPts.push([x, y]);
    }

    strokes.push({ pts: mainPts, len: strokeLen(mainPts), w: 1.15, alpha: 0.92 });

    // 2. Secondary erratic overlapping polygonal shards & tight inner tangle
    const shards = 4 + Math.floor(rng() * 4);
    for (let k = 0; k < shards; k++) {
      const pts = [];
      const count = 4 + Math.floor(rng() * 5);
      for (let i = 0; i < count; i++) {
        const a = rand(rng, 0, Math.PI * 2);
        const r = scale * rand(rng, 0.14, 1.06);
        pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      }
      strokes.push({ pts, len: strokeLen(pts), w: 0.85, alpha: 0.62 });
    }
  }

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    w = Math.max(120, Math.round(rect.width));
    h = Math.max(220, Math.round(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    buildGeometry(seed);
    render(0);
  }

  function render(boilFrame) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#ffffff';
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 6;
    ctx.lineCap = 'butt';

    const boilAmp = prefersReduced ? 0 : 1.05;

    // Compute [startFrac, endFrac] window along each stroke for draw-in -> hold -> unravel loop
    let headProgress = 1;
    let tailProgress = 0;
    if (!prefersReduced) {
      if (cycleTime < DRAW_DUR) {
        const u = clamp(cycleTime / DRAW_DUR, 0, 1);
        headProgress = 1 - Math.pow(1 - u, 2.2);
      } else if (cycleTime < HOLD_END) {
        headProgress = 1;
        tailProgress = 0;
      } else if (cycleTime < UNRAVEL_END) {
        const u = clamp((cycleTime - HOLD_END) / (UNRAVEL_END - HOLD_END), 0, 1);
        tailProgress = Math.pow(u, 1.8);
      } else {
        return; // brief dark breath before next seeded scribble draws in
      }
    }

    for (let s = 0; s < strokes.length; s++) {
      const st = strokes[s];
      const delay = s * 0.06;
      const endFrac = clamp((headProgress - delay) / Math.max(0.25, 1 - delay), 0, 1);
      const startFrac = clamp((tailProgress - delay * 0.5) / Math.max(0.25, 1 - delay * 0.5), 0, 1);
      if (endFrac - startFrac <= 0.002) continue;

      const startDist = st.len * startFrac;
      const endDist = st.len * endFrac;
      let acc = 0;
      let penDown = false;

      ctx.beginPath();
      ctx.lineWidth = st.w;
      ctx.globalAlpha = st.alpha;

      const ptAt = (x, y, idx) => {
        const h1 = Math.sin(idx * 17.1 + (boilFrame + s * 5) * 41.3) * 43758.5;
        const h2 = Math.cos(idx * 29.7 + (boilFrame + s * 3) * 19.7) * 24634.6;
        let ox = ((h1 - Math.floor(h1)) - 0.5) * 2 * boilAmp;
        let oy = ((h2 - Math.floor(h2)) - 0.5) * 2 * boilAmp;

        if (pointer.active) {
          const dx = x - pointer.x;
          const dy = y - pointer.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < 10000 && d2 > 1) {
            const d = Math.sqrt(d2);
            const push = (1 - d / 100) * 12;
            ox += (dx / d) * push;
            oy += (dy / d) * push;
          }
        }
        return [x + ox, y + oy];
      };

      for (let i = 1; i < st.pts.length; i++) {
        const ax = st.pts[i - 1][0];
        const ay = st.pts[i - 1][1];
        const bx = st.pts[i][0];
        const by = st.pts[i][1];
        const seg = Math.hypot(bx - ax, by - ay);
        const segStart = acc;
        const segEnd = acc + seg;
        acc = segEnd;

        if (segEnd < startDist) continue;
        if (segStart > endDist) break;

        const t0 = seg > 0.001 ? clamp((startDist - segStart) / seg, 0, 1) : 0;
        const t1 = seg > 0.001 ? clamp((endDist - segStart) / seg, 0, 1) : 1;

        const sx = ax + (bx - ax) * t0;
        const sy = ay + (by - ay) * t0;
        const ex = ax + (bx - ax) * t1;
        const ey = ay + (by - ay) * t1;

        if (!penDown) {
          const ps = ptAt(sx, sy, i - 1);
          ctx.moveTo(ps[0], ps[1]);
          penDown = true;
        }
        const pe = ptAt(ex, ey, i);
        ctx.lineTo(pe[0], pe[1]);
      }
      ctx.stroke();
    }
  }

  let rafId = 0;
  let lastNow = performance.now();
  let boilClock = 0;
  let boilFrame = 0;

  function tick(now) {
    rafId = window.requestAnimationFrame(tick);
    if (!isVisible) return;
    const dt = Math.min((now - lastNow) / 1000, 0.05);
    lastNow = now;

    cycleTime += dt;
    if (cycleTime >= CYCLE_DUR) {
      cycleTime = 0;
      loopGen += 1;
      buildGeometry(seed);
    }

    boilClock += dt;
    if (boilClock >= 0.098) {
      boilClock = 0;
      boilFrame = (boilFrame + 1) % 6;
    }

    render(boilFrame);
  }

  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    pointer.x = e.clientX - r.left;
    pointer.y = e.clientY - r.top;
    pointer.active = true;
  });
  canvas.addEventListener('pointerleave', () => {
    pointer.active = false;
  });
  if (onClickReseed) {
    canvas.addEventListener('click', () => onClickReseed());
  }

  const ro = new ResizeObserver(resize);
  ro.observe(canvas.parentElement);

  const io = new IntersectionObserver(
    (entries) => {
      isVisible = entries[0]?.isIntersecting ?? true;
    },
    { threshold: 0.01 }
  );
  io.observe(canvas);

  resize();
  if (!prefersReduced) {
    rafId = window.requestAnimationFrame(tick);
  }

  return {
    reseed(nextSeed) {
      seed = nextSeed >>> 0;
      loopGen = 0;
      cycleTime = prefersReduced ? DRAW_DUR : 0;
      buildGeometry(seed);
      render(0);
    },
    destroy() {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      io.disconnect();
    },
  };
}
