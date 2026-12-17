/* Custom hand-drawn cursor with a scribbling ink trail.
   Desktop fine pointers only, disabled under reduced motion.
   Ink colour follows the theme: dark ink on the light theme, white on dark. */

import './cursor.css';

const INK_LIGHT_THEME = '22, 24, 15'; // #16180f
const INK_DARK_THEME = '250, 248, 240'; // warm paper-white

const TRAIL_LIFE = 950; // ms a sample lives
const TRAIL_STEP = 4; // px resample spacing along the stroke
const BUCKETS = 6; // alpha / width buckets for the trail
const DPR_CAP = 2;
const RING_REST = 7.6;
const RING_HOVER = 17;
const INTERACTIVE =
  'a, button, [role="tab"], summary, label, .gallery__zoom, input, select, textarea';

function catmull(p0, p1, p2, p3, u) {
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    0.5 *
    (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
  );
}

export function initCursor() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!fine || reduced) return;

  const root = document.documentElement;
  root.classList.add('has-cursor');

  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  // Light theme -> dark ink only; dark theme -> white ink only.
  function themeInk() {
    const t = root.dataset.theme || (darkQuery.matches ? 'dark' : 'light');
    return t === 'dark' ? INK_DARK_THEME : INK_LIGHT_THEME;
  }
  let ink = themeInk();

  const canvas = document.createElement('canvas');
  canvas.className = 'cursor-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    root.classList.remove('has-cursor');
    canvas.remove();
    return;
  }

  let vw = 0;
  let vh = 0;
  let dpr = 1;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
    vw = window.innerWidth;
    vh = window.innerHeight;
    canvas.width = Math.max(1, Math.round(vw * dpr));
    canvas.height = Math.max(1, Math.round(vh * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);
  }
  resize();
  window.addEventListener('resize', resize, { passive: true });

  // ---- state -------------------------------------------------------------
  const samples = []; // { x, y, t }
  let px = -100;
  let py = -100;
  let visible = false;
  let hovered = false;
  let hoverEl = null;

  let curR = RING_REST;
  let hoverAmt = 0;
  let headAlpha = 0;

  let running = false;
  let lastT = performance.now();
  let lastMove = 0;

  function wake() {
    if (running || document.hidden) return;
    running = true;
    lastT = performance.now();
    window.requestAnimationFrame(frame);
  }

  // ---- trail drawing -----------------------------------------------------
  function drawTrail(now) {
    while (samples.length && now - samples[0].t > TRAIL_LIFE) samples.shift();
    if (samples.length < 2) return;

    // 1. Smooth polyline through samples (Catmull-Rom, dense)
    const n = samples.length;
    const dense = [{ x: samples[0].x, y: samples[0].y, t: samples[0].t }];
    const K = 6;
    for (let i = 0; i < n - 1; i++) {
      const p0 = samples[i - 1] || samples[i];
      const p1 = samples[i];
      const p2 = samples[i + 1];
      const p3 = samples[i + 2] || p2;
      for (let k = 1; k <= K; k++) {
        const u = k / K;
        dense.push({
          x: catmull(p0.x, p1.x, p2.x, p3.x, u),
          y: catmull(p0.y, p1.y, p2.y, p3.y, u),
          t: p1.t + (p2.t - p1.t) * u,
        });
      }
    }

    // 2. Resample at fixed arc-length spacing so wobble is stable per pixel
    const pts = [];
    let carry = 0;
    let arc = 0;
    let prev = dense[0];
    pts.push({ x: prev.x, y: prev.y, t: prev.t, arc: 0 });
    for (let i = 1; i < dense.length; i++) {
      const cur = dense[i];
      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      const seg = Math.hypot(dx, dy);
      if (seg < 1e-4) continue;
      let d = TRAIL_STEP - carry;
      while (d <= seg) {
        const f = d / seg;
        arc += TRAIL_STEP;
        pts.push({
          x: prev.x + dx * f,
          y: prev.y + dy * f,
          t: prev.t + (cur.t - prev.t) * f,
          arc,
        });
        d += TRAIL_STEP;
      }
      carry = seg - (d - TRAIL_STEP);
      prev = cur;
    }
    const head = dense[dense.length - 1];
    const tailP = pts[pts.length - 1];
    const extra = Math.hypot(head.x - tailP.x, head.y - tailP.y);
    if (extra > 0.6) {
      arc = tailP.arc + extra;
      pts.push({ x: head.x, y: head.y, t: head.t, arc });
    } else {
      tailP.x = head.x;
      tailP.y = head.y;
      tailP.t = head.t;
    }
    const m = pts.length;
    if (m < 2) return;
    const totalArc = pts[m - 1].arc;

    // 3. Per-point normal, age and bucket. Wobble is anchored to the head
    //    (distance-from-head) so the pattern doesn't slide while the tail fades.
    const info = new Array(m);
    for (let i = 0; i < m; i++) {
      const a = pts[i > 0 ? i - 1 : 0];
      const b = pts[i < m - 1 ? i + 1 : m - 1];
      let tx = b.x - a.x;
      let ty = b.y - a.y;
      const len = Math.hypot(tx, ty) || 1;
      tx /= len;
      ty /= len;
      const p = pts[i];
      const life = Math.max(0, Math.min(1, 1 - (now - p.t) / TRAIL_LIFE));
      const bucket = Math.min(BUCKETS - 1, Math.floor(life * BUCKETS));
      info[i] = { x: p.x, y: p.y, nx: -ty, ny: tx, s: totalArc - p.arc, bucket };
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 4. Main stroke + faint echo stroke, bucketed into a few alpha/width steps
    for (let pass = 0; pass < 2; pass++) {
      const echo = pass === 1;
      const pos = new Array(m);
      for (let i = 0; i < m; i++) {
        const it = info[i];
        const s = it.s;
        const taper = Math.min(1, s / 16);
        const off = echo
          ? 1.9 + taper * (Math.sin(s * 0.07 + 0.9) * 2.2 + Math.sin(s * 0.047 + 2.9) * 1.05)
          : taper * (Math.sin(s * 0.086) * 1.9 + Math.sin(s * 0.033 + 1.7) * 1.2);
        pos[i] = { x: it.x + it.nx * off, y: it.y + it.ny * off, b: it.bucket };
      }

      let curB = -1;
      let open = false;
      let lastX = 0;
      let lastY = 0;
      for (let i = 0; i < m; i++) {
        const p = pos[i];
        if (p.b !== curB) {
          if (open) ctx.stroke();
          curB = p.b;
          const q = (curB + 0.5) / BUCKETS;
          const alpha = (echo ? 0.4 : 1.0) * Math.pow(q, 0.85);
          const width = (0.85 + 1.95 * Math.pow(q, 0.8)) * (echo ? 0.72 : 1);
          ctx.strokeStyle = `rgba(${ink},${alpha.toFixed(3)})`;
          ctx.lineWidth = width;
          ctx.beginPath();
          if (open) ctx.moveTo(lastX, lastY);
          else ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x, p.y);
          open = true;
        } else {
          ctx.lineTo(p.x, p.y);
        }
        lastX = p.x;
        lastY = p.y;
      }
      if (open) ctx.stroke();
    }
  }

  // ---- head cursor -------------------------------------------------------
  function wobblyRing(r, start, lw, alpha, phase, wob, sweep) {
    const N = 46;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const th = start + u * sweep;
      const rr =
        r +
        Math.sin(th * 3 + phase * 3.1) * wob +
        Math.sin(th * 5 - phase * 2.3 + 1.2) * wob * 0.55;
      const x = Math.cos(th) * rr;
      const y = Math.sin(th) * rr;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(${ink},${alpha.toFixed(3)})`;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  function drawHead(now, dt) {
    const targetR = hovered ? RING_HOVER : RING_REST;
    curR += (targetR - curR) * (1 - Math.exp(-dt / 95));
    hoverAmt += ((hovered ? 1 : 0) - hoverAmt) * (1 - Math.exp(-dt / 110));
    headAlpha += ((visible ? 1 : 0) - headAlpha) * (1 - Math.exp(-dt / 80));
    if (headAlpha < 0.008) return;

    const a = headAlpha;
    ctx.save();
    ctx.translate(px, py);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Small centre dot
    ctx.fillStyle = `rgba(${ink},${(0.95 * a).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();

    const rest = 1 - hoverAmt;
    if (rest > 0.01) {
      wobblyRing(curR, -0.4, 1.55, 0.9 * a * rest, 0.7, 0.75, Math.PI * 2 * 1.02);
    }
    if (hoverAmt > 0.01) {
      const t = now * 0.001;
      // Two loose, slowly rotating strokes like a circled-in link
      wobblyRing(curR, t * 0.9, 1.7, 0.95 * a * hoverAmt, t * 0.9, 1.5, Math.PI * 2 * 1.09);
      wobblyRing(curR - 1.9, -t * 0.7 + 1.4, 1.25, 0.55 * a * hoverAmt, -t * 0.7 + 1.4, 1.9, Math.PI * 2 * 1.06);
    }
    ctx.restore();
  }

  // ---- frame loop --------------------------------------------------------
  function frame() {
    running = false;
    if (document.hidden) return;
    const now = performance.now();
    const dt = Math.min(Math.max(now - lastT, 0), 48);
    lastT = now;
    ink = themeInk();

    ctx.clearRect(0, 0, vw, vh);
    drawTrail(now);
    drawHead(now, dt);

    const targetHover = hovered ? 1 : 0;
    const targetVis = visible ? 1 : 0;
    const busy =
      samples.length > 0 ||
      now - lastMove < 120 ||
      Math.abs((hovered ? RING_HOVER : RING_REST) - curR) > 0.05 ||
      Math.abs(targetHover - hoverAmt) > 0.008 ||
      Math.abs(targetVis - headAlpha) > 0.008 ||
      (visible && hoverAmt > 0.008);
    if (busy) wake();
  }

  // ---- events ------------------------------------------------------------
  function onMove(e) {
    if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    const x = e.clientX;
    const y = e.clientY;
    const now = performance.now();
    px = x;
    py = y;
    if (!visible) {
      visible = true;
      headAlpha = 0;
    }
    lastMove = now;
    const last = samples[samples.length - 1];
    if (!last || Math.hypot(x - last.x, y - last.y) > 0.8) {
      samples.push({ x, y, t: now });
      if (samples.length > 400) samples.shift();
    } else {
      last.t = now;
    }
    wake();
  }

  function onOver(e) {
    const t = e.target;
    const el = t && typeof t.closest === 'function' ? t.closest(INTERACTIVE) : null;
    if (el !== hoverEl) {
      hoverEl = el;
      hovered = Boolean(el);
      wake();
    }
  }

  function onOut(e) {
    const t = e.relatedTarget;
    const el = t && typeof t.closest === 'function' ? t.closest(INTERACTIVE) : null;
    if (el !== hoverEl) {
      hoverEl = el;
      hovered = Boolean(el);
      wake();
    }
  }

  function onLeave() {
    if (!visible && !samples.length && !hovered) return;
    visible = false;
    hovered = false;
    hoverEl = null;
    // Let the remaining trail fade out quickly (~160ms instead of up to 0.9s)
    const now = performance.now();
    const keep = 160;
    for (const s of samples) {
      if (now - s.t < TRAIL_LIFE - keep) s.t = now - (TRAIL_LIFE - keep);
    }
    wake();
  }

  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onMove, { passive: true });
  document.addEventListener('pointerover', onOver, { passive: true });
  document.addEventListener('pointerout', onOut, { passive: true });
  document.addEventListener('pointerleave', onLeave, { passive: true });
  document.addEventListener('mouseout', (e) => {
    if (!e.relatedTarget) onLeave();
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      lastT = performance.now();
      wake();
    }
  });
  window.addEventListener('pagehide', () => {
    samples.length = 0;
    visible = false;
  });

  // Repaint in the new ink colour the moment the theme is switched
  if ('MutationObserver' in window) {
    new MutationObserver(() => {
      ink = themeInk();
      wake();
    }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  }
  const onScheme = () => {
    ink = themeInk();
    wake();
  };
  if (darkQuery.addEventListener) darkQuery.addEventListener('change', onScheme);
  else if (darkQuery.addListener) darkQuery.addListener(onScheme);
}
