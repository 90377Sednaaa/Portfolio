/**
 * Hero parallax — layered scroll + pointer depth for the hero sky scene.
 * Writes --px / --py (px) on individual layers; style.css applies them with
 * the `translate` property so existing drift / rotate transforms keep working.
 * No-ops under prefers-reduced-motion.
 */
export function initHeroParallax() {
  const hero = document.querySelector('.hero');
  if (!hero) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const q = (sel) => hero.querySelector(sel);

  // px/py: pointer amplitude in px (0 = ignore pointer)
  // scroll: vertical lag factor (positive = layer moves slower than the page)
  // invert: layer drifts against the pointer for depth
  const layers = [
    { el: q('.hero__sun'), px: 18, py: 12, scroll: 0.1, invert: true },
    { el: q('.cloud--1'), px: 30, py: 16, scroll: 0.22, invert: true },
    { el: q('.cloud--2'), px: 18, py: 10, scroll: 0.14, invert: true },
    { el: q('.cloud--3'), px: 40, py: 20, scroll: 0.3, invert: true },
    { el: q('.cloud--4'), px: 24, py: 12, scroll: 0.18, invert: true },
    { el: q('.hero__copy'), px: 7, py: 5, scroll: 0.12, invert: false },
    { el: q('.hero__hand'), px: 16, py: 10, scroll: 0.24, invert: false },
    { el: q('.hero__aside'), px: 10, py: 6, scroll: 0.16, invert: false },
    { el: q('.hero__meadow-lines'), px: 12, py: 0, scroll: 0, invert: false },
  ].filter((l) => l.el);

  const scrollFadeEl = q('.hero__scroll');
  const finePointer = window.matchMedia('(pointer: fine)').matches;

  let targetX = 0;
  let targetY = 0;
  let curX = 0;
  let curY = 0;
  let scrollY = 0;
  let visible = true;
  let rafId = 0;
  let last = 0;
  let contextLost = false;

  function onPointerMove(e) {
    const r = hero.getBoundingClientRect();
    if (r.height <= 0) return;
    targetX = ((e.clientX - r.left) / r.width - 0.5) * 2;
    targetY = ((e.clientY - r.top) / r.height - 0.5) * 2;
  }

  function onPointerLeave() {
    targetX = 0;
    targetY = 0;
  }

  function onScroll() {
    scrollY = window.scrollY || window.pageYOffset || 0;
  }

  function frame(now) {
    rafId = 0;
    if (!visible || contextLost || document.hidden) {
      last = 0;
      return;
    }
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0.016;
    last = now;

    // Smooth the pointer with a little inertia
    const ease = finePointer ? Math.min(1, dt * 4.2) : 1;
    curX += (targetX - curX) * ease;
    curY += (targetY - curY) * ease;

    const heroH = hero.offsetHeight || window.innerHeight || 1;
    const sp = Math.min(scrollY, heroH * 1.15);

    for (const l of layers) {
      const dir = l.invert ? -1 : 1;
      const x = curX * l.px * dir;
      const y = curY * l.py * dir + sp * l.scroll;
      l.el.style.setProperty('--px', `${x.toFixed(1)}px`);
      l.el.style.setProperty('--py', `${y.toFixed(1)}px`);
    }

    if (scrollFadeEl) {
      const fade = Math.max(0, 1 - sp / (heroH * 0.45));
      scrollFadeEl.style.opacity = fade.toFixed(2);
    }

    rafId = window.requestAnimationFrame(frame);
  }

  function start() {
    if (!rafId && visible && !document.hidden) {
      last = 0;
      rafId = window.requestAnimationFrame(frame);
    }
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  onScroll();

  if (finePointer) {
    hero.addEventListener('pointermove', onPointerMove, { passive: true });
    hero.addEventListener('pointerleave', onPointerLeave, { passive: true });
  }

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0].isIntersecting;
        if (visible) start();
      },
      { threshold: 0.01 }
    );
    io.observe(hero);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) start();
  });

  start();
}
