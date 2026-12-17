import './motion.css';

/* ==========================================================================
   Scroll-linked motion
   --------------------------------------------------------------------------
   initScrollMotion(opts) — opts.lenis may be a Lenis instance (or null).

   - One passive scroll listener + one rAF batch, no scroll-jacking.
   - Element offsets are cached (offsetTop chain, so our own transforms never
     skew the measurements) and recomputed on resize, load, fonts, late
     timeouts and body ResizeObserver — never read inside the rAF loop.
   - Elements only get CSS custom properties (--sx / --sy / --sr); motion.css
     composes the actual transforms.
   - [data-scroll-draw] elements get a scroll-driven stroke draw.
   - Everything no-ops when prefers-reduced-motion: reduce.
   ========================================================================== */

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, p) => a + (b - a) * p;
const r2 = (n) => Math.round(n * 100) / 100;

const SHAPE_SELECTOR = 'path, circle, line, ellipse, polyline, polygon';

/* Elements that get scroll-linked variables. `map(p)` returns [varName, value, unit].
   p runs 0 -> 1 as the element travels from the bottom edge of the viewport
   (its top at 100% vh) to the top edge (its bottom at 0). */
const TRACKER_DEFS = [
  {
    sel: '.about__orb',
    map: (p) => [
      ['--sr', lerp(-30, 30, p), 'deg'],
      ['--sy', lerp(50, -50, p), 'px'],
    ],
  },
  {
    sel: '.project__doodle--koma',
    map: (p) => [
      ['--sx', lerp(-70, 70, p), 'px'],
      ['--sr', lerp(-4, 4, p), 'deg'],
    ],
  },
  {
    sel: '.project__doodle--subly',
    map: (p) => [
      ['--sx', lerp(-70, 70, p), 'px'],
      ['--sr', lerp(-4, 4, p), 'deg'],
    ],
  },
  {
    sel: '.experience__plane',
    map: (p) => [
      ['--sx', lerp(-50, 60, p), 'px'],
      ['--sy', lerp(40, -40, p), 'px'],
      ['--sr', lerp(-6, 6, p), 'deg'],
    ],
  },
  {
    sel: '.toolkit__flower',
    map: (p) => [
      ['--sy', lerp(30, -30, p), 'px'],
      ['--sr', lerp(-5, 5, p), 'deg'],
    ],
  },
  {
    sel: '.contact__arrow',
    map: (p) => [
      ['--sx', lerp(0, 10, p), 'px'],
      ['--sy', lerp(0, -6, p), 'px'],
    ],
  },
  {
    sel: '.contact__flowers',
    map: (p) => [
      ['--sy', lerp(26, -26, p), 'px'],
      ['--sr', lerp(-4, 4, p), 'deg'],
    ],
  },
  {
    // "look up." copy sits inside the sticky sky section, so use the section's
    // sticky travel (section top pinned -> sticky release) as progress.
    sel: '.sky-moment__copy',
    sectionSel: '.sky-moment',
    mode: 'sticky',
    map: (p) => [['--sy', lerp(0, -40, p), 'px']],
  },
];

/* Hero layers: direct scrollY parallax while the hero leaves. */
const HERO_DEFS = [
  { sel: '.hero__canvas', factor: 0.12, cap: 120 },
  { sel: '.hero__sky', factor: 0.08, cap: 60 },
  { sel: '.hero__meadow', factor: 0.035, cap: 28 },
];

/* Untransformed document offset of an element (ignores CSS transforms). */
function measure(el) {
  if (!el) return { top: 0, height: 0 };
  let top = 0;
  let node = el;
  while (node && node !== document.body && node !== document.documentElement) {
    top += node.offsetTop || 0;
    node = node.offsetParent;
  }
  let height = el.offsetHeight || 0;
  if (!height) {
    const rect = el.getBoundingClientRect();
    top = rect.top + (window.scrollY || window.pageYOffset || 0);
    height = rect.height;
  }
  return { top, height };
}

function startMotion(opts) {
  const docEl = document.documentElement;
  let destroyed = false;
  let rafId = 0;
  let resizeRaf = 0;
  let heroBottom = 0;
  let lastProgress = '';
  const timers = [];

  /* ---------- Progress line ---------- */

  const progressBar = document.createElement('div');
  progressBar.className = 'motion-progress';
  progressBar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(progressBar);

  /* ---------- Trackers ---------- */

  const items = [];

  for (const def of TRACKER_DEFS) {
    const el = document.querySelector(def.sel);
    if (!el) continue;
    items.push({
      el,
      map: def.map,
      mode: def.mode || 'self',
      sectionEl: def.sectionSel ? document.querySelector(def.sectionSel) : null,
      top: 0,
      height: 0,
      last: Object.create(null),
    });
  }

  for (const def of HERO_DEFS) {
    const el = document.querySelector(def.sel);
    if (!el) continue;
    items.push({
      el,
      mode: 'hero',
      top: 0,
      height: 0,
      last: Object.create(null),
      map: (y) => [['--sy', Math.min(y * def.factor, def.cap), 'px']],
    });
  }

  const hero = document.querySelector('.hero');

  /* ---------- Scroll-draw shapes ---------- */

  const drawItems = [];

  function setupDraw() {
    let added = false;
    document.querySelectorAll('[data-scroll-draw]').forEach((el) => {
      if (el.dataset.motionDrawReady === '1') return;
      el.dataset.motionDrawReady = '1';
      const shapes = [];
      el.querySelectorAll(SHAPE_SELECTOR).forEach((shape) => {
        // Leave dotted trails and any pre-dashed strokes alone.
        if (shape.hasAttribute('stroke-dasharray') || shape.style.strokeDasharray) return;
        let len = 0;
        try {
          len = shape.getTotalLength();
        } catch (err) {
          return;
        }
        if (!len || !Number.isFinite(len)) return;
        shape.style.strokeDasharray = String(r2(len));
        shape.style.strokeDashoffset = String(r2(len));
        shapes.push({ shape, len });
      });
      if (!shapes.length) return;
      const m = measure(el);
      drawItems.push({ el, shapes, top: m.top, height: m.height, last: NaN });
      added = true;
    });
    if (added) requestRender();
  }

  /* ---------- Apply ---------- */

  function apply(item, pairs) {
    for (const [name, value, unit] of pairs) {
      const str = r2(value) + unit;
      if (item.last[name] === str) continue;
      item.last[name] = str;
      item.el.style.setProperty(name, str);
    }
  }

  /* ---------- Render (single rAF batch, no layout reads) ---------- */

  function render() {
    rafId = 0;
    if (destroyed) return;

    const y = window.scrollY || window.pageYOffset || docEl.scrollTop || 0;
    const vh = window.innerHeight || docEl.clientHeight || 0;
    const margin = vh * 0.3;
    const viewBottom = y + vh;

    for (const t of items) {
      if (t.mode === 'hero') {
        if (heroBottom && y > heroBottom + vh) continue;
        apply(t, t.map(y));
        continue;
      }

      // Skip everything that is not near the viewport.
      if (viewBottom + margin < t.top || y - margin > t.top + t.height) continue;

      let p;
      if (t.mode === 'sticky') {
        const span = t.height - vh;
        p = clamp01(span > 0 ? (y - t.top) / span : 0);
      } else {
        const span = t.height + vh;
        p = clamp01(span > 0 ? (y - (t.top - vh)) / span : 0);
      }
      apply(t, t.map(p));
    }

    // Scroll-driven stroke drawing: 0 at 85% vh, 1 at 35% vh.
    for (const d of drawItems) {
      if (viewBottom + margin < d.top || y - margin > d.top + d.height) continue;
      const topInViewport = d.top - y;
      const p = clamp01((vh * 0.85 - topInViewport) / (vh * 0.5));
      if (p === d.last) continue;
      d.last = p;
      const inv = 1 - p;
      for (const s of d.shapes) {
        s.shape.style.strokeDashoffset = p >= 0.999 ? '0' : String(r2(s.len * inv));
      }
    }

    // Page progress line.
    if (progressBar) {
      const total = (docEl.scrollHeight || 0) - vh;
      const prog = total > 0 ? clamp01(y / total) : 0;
      const str = String(Math.round(prog * 1000) / 1000);
      if (str !== lastProgress) {
        lastProgress = str;
        progressBar.style.setProperty('--scroll-progress', str);
      }
    }
  }

  function requestRender() {
    if (destroyed || rafId) return;
    rafId = window.requestAnimationFrame(render);
  }

  /* ---------- Measurement ---------- */

  function measureAll() {
    if (destroyed) return;
    for (const t of items) {
      if (t.mode === 'hero') continue;
      const target = t.mode === 'sticky' && t.sectionEl ? t.sectionEl : t.el;
      const m = measure(target);
      t.top = m.top;
      t.height = m.height;
      t.last = Object.create(null);
    }
    if (hero) {
      const m = measure(hero);
      heroBottom = m.top + m.height;
    }
    for (const d of drawItems) {
      const m = measure(d.el);
      d.top = m.top;
      d.height = m.height;
      d.last = NaN;
    }
    requestRender();
  }

  function scheduleMeasure() {
    if (destroyed || resizeRaf) return;
    resizeRaf = window.requestAnimationFrame(() => {
      resizeRaf = 0;
      measureAll();
    });
  }

  function onLoad() {
    if (destroyed) return;
    setupDraw();
    measureAll();
  }

  /* ---------- Wire up ---------- */

  window.addEventListener('scroll', requestRender, { passive: true });
  window.addEventListener('resize', scheduleMeasure, { passive: true });
  window.addEventListener('load', onLoad, { once: true });
  if (opts && opts.lenis && typeof opts.lenis.on === 'function') {
    opts.lenis.on('scroll', requestRender);
  }

  let ro = null;
  if ('ResizeObserver' in window && document.body) {
    ro = new ResizeObserver(scheduleMeasure);
    ro.observe(document.body);
  }

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (!destroyed) onLoad();
    });
  }
  [350, 900, 1800].forEach((ms) => {
    timers.push(
      window.setTimeout(() => {
        if (!destroyed) onLoad();
      }, ms)
    );
  });

  // First pass.
  measureAll();
  setupDraw();
  requestRender();

  /* ---------- Teardown ---------- */

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (rafId) window.cancelAnimationFrame(rafId);
    if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
    window.removeEventListener('scroll', requestRender);
    window.removeEventListener('resize', scheduleMeasure);
    window.removeEventListener('load', onLoad);
    if (ro) ro.disconnect();
    timers.forEach((id) => window.clearTimeout(id));
    if (opts && opts.lenis && typeof opts.lenis.off === 'function') {
      opts.lenis.off('scroll', requestRender);
    }
    if (progressBar && progressBar.parentNode) progressBar.parentNode.removeChild(progressBar);
    for (const t of items) {
      t.el.style.removeProperty('--sx');
      t.el.style.removeProperty('--sy');
      t.el.style.removeProperty('--sr');
    }
    for (const d of drawItems) {
      for (const s of d.shapes) {
        s.shape.style.strokeDasharray = '';
        s.shape.style.strokeDashoffset = '';
      }
      delete d.el.dataset.motionDrawReady;
    }
  }

  return {
    refresh() {
      if (destroyed) return;
      setupDraw();
      measureAll();
    },
    destroy,
  };
}

let current = null;

export function initScrollMotion(opts = {}) {
  if (current) {
    current.destroy();
    current = null;
  }

  const handle = {
    active: false,
    refresh() {},
    destroy() {},
  };

  if (typeof window === 'undefined' || typeof document === 'undefined') return handle;

  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  let inst = null;

  const start = () => startMotion(opts);
  const onChange = () => {
    if (mq.matches) {
      if (inst) {
        inst.destroy();
        inst = null;
        handle.active = false;
      }
    } else if (!inst) {
      inst = start();
      handle.active = true;
    }
  };

  if (!mq.matches) {
    inst = start();
    handle.active = true;
  }

  if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);

  handle.refresh = () => {
    if (inst) inst.refresh();
    else if (!mq.matches) {
      inst = start();
      handle.active = true;
    }
  };
  handle.destroy = () => {
    if (typeof mq.removeEventListener === 'function') mq.removeEventListener('change', onChange);
    if (inst) {
      inst.destroy();
      inst = null;
    }
    handle.active = false;
    if (current === handle) current = null;
  };

  current = handle;
  return handle;
}
