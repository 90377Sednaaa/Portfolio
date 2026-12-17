import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource-variable/newsreader/opsz-italic.css';
import '@fontsource/courier-prime/latin-400.css';
import '@fontsource/courier-prime/latin-700.css';
import '@fontsource/caveat/latin-500.css';
import '@fontsource/caveat/latin-600.css';
import './style.css';

import Lenis from 'lenis';
import { DOODLES } from './doodles.js';
import { initGalleries } from './gallery.js';
import { initScrollMotion } from './motion.js';
import { initHeroParallax } from './hero-parallax.js';
import { initCursor } from './cursor.js';
import { initScribbles } from './scribbles.js';
import { initTheme } from './theme.js';

document.documentElement.classList.add('js-ready');

const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const state = { lenis: null, closeMenu: null, menuOpen: () => false };

/* --------------------------------------------------------------------------
   Doodles — hydrate placeholders with inline SVG
   -------------------------------------------------------------------------- */

function initDoodles() {
  document.querySelectorAll('[data-doodle]').forEach((el) => {
    const name = el.dataset.doodle;
    const doodle = DOODLES[name];
    if (!doodle) return;
    const meadow = name === 'meadow';
    const stroke = el.dataset.stroke || (meadow ? '2.2' : '2.4');
    el.innerHTML = `<svg viewBox="${doodle.viewBox}" ${meadow ? 'preserveAspectRatio="none"' : ''} fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${doodle.body}</svg>`;
  });

  // Draw-on animation for [data-draw] doodles
  const drawItems = Array.from(document.querySelectorAll('[data-draw]'));
  drawItems.forEach((el) => {
    const shapes = Array.from(el.querySelectorAll('path, circle, line, ellipse, polyline, polygon'));
    shapes.forEach((shape) => {
      if (shape.hasAttribute('stroke-dasharray')) return;
      let len = 0;
      try {
        len = shape.getTotalLength();
      } catch (err) {
        return;
      }
      if (!len || !Number.isFinite(len)) return;
      shape.dataset.drawLen = String(len);
      shape.style.strokeDasharray = String(len);
      shape.style.strokeDashoffset = prefersReduced ? '0' : String(len);
    });
  });

  if (prefersReduced || !('IntersectionObserver' in window)) {
    drawItems.forEach((el) => el.classList.add('is-drawn'));
    return;
  }

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        const shapes = Array.from(el.querySelectorAll('[data-draw-len]'));
        shapes.forEach((shape, i) => {
          shape.style.transitionDelay = `${Math.min(i * 0.09, 1.1)}s`;
          shape.style.strokeDashoffset = '0';
        });
        el.classList.add('is-drawn');
        io.unobserve(el);
      });
    },
    { threshold: 0.2, rootMargin: '0px 0px -6% 0px' }
  );
  drawItems.forEach((el) => io.observe(el));
}

/* --------------------------------------------------------------------------
   Scroll reveal
   -------------------------------------------------------------------------- */

function initReveal() {
  const els = Array.from(document.querySelectorAll('[data-reveal]'));
  if (prefersReduced || !('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('is-in'));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          io.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.08, rootMargin: '0px 0px -6% 0px' }
  );
  els.forEach((el) => io.observe(el));
}

/* --------------------------------------------------------------------------
   Header, scroll spy
   -------------------------------------------------------------------------- */

function initHeader() {
  const header = document.querySelector('[data-header]');
  if (!header) return;
  const navLinks = Array.from(document.querySelectorAll('[data-nav-link]'));
  const sectionIds = ['about', 'experience', 'work', 'toolkit', 'contact'];
  let ticking = false;

  function update() {
    ticking = false;
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    header.classList.toggle('is-scrolled', y > 48);

    const probe = y + window.innerHeight * 0.36;
    let current = '';
    for (const id of sectionIds) {
      const el = document.getElementById(id);
      if (el && el.offsetTop <= probe) current = id;
    }
    navLinks.forEach((link) => {
      const on = link.getAttribute('href') === `#${current}`;
      link.classList.toggle('is-active', on);
      if (on) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
  }

  function requestUpdate() {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(update);
    }
  }

  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', requestUpdate, { passive: true });
  update();
}

/* --------------------------------------------------------------------------
   Lenis smooth scrolling + anchor links
   -------------------------------------------------------------------------- */

function initSmoothScroll() {
  if (!prefersReduced) {
    const lenis = new Lenis({
      duration: 1.15,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      wheelMultiplier: 0.95,
      touchMultiplier: 1.5,
    });
    state.lenis = lenis;

    function raf(time) {
      lenis.raf(time);
      window.requestAnimationFrame(raf);
    }
    window.requestAnimationFrame(raf);
  }

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#"]');
    if (!link) return;
    const hash = link.getAttribute('href');
    if (!hash || hash === '#') return;
    const target = hash === '#top' ? document.body : document.querySelector(hash);
    if (!target) return;
    e.preventDefault();

    const wasOpen = state.menuOpen();
    if (wasOpen && state.closeMenu) state.closeMenu({ restoreFocus: false });

    const scrollToTarget = () => {
      if (state.lenis) {
        if (hash === '#top') state.lenis.scrollTo(0, { duration: 1.4 });
        else state.lenis.scrollTo(target, { duration: 1.4 });
      } else {
        const top = hash === '#top' ? 0 : target.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top, behavior: prefersReduced ? 'auto' : 'smooth' });
      }
      if (history.replaceState) history.replaceState(null, '', hash === '#top' ? location.pathname + location.search : hash);
    };

    if (wasOpen) window.setTimeout(scrollToTarget, 80);
    else scrollToTarget();
  });
}

/* --------------------------------------------------------------------------
   Mobile menu
   -------------------------------------------------------------------------- */

function initMenu() {
  const toggle = document.querySelector('[data-menu-toggle]');
  const menu = document.querySelector('[data-menu]');
  const header = document.querySelector('[data-header]');
  if (!toggle || !menu) return;

  let open = false;
  menu.inert = true;

  function setOpen(next, opts = {}) {
    const { restoreFocus = true } = opts;
    if (next === open) return;
    open = next;
    menu.classList.toggle('is-open', open);
    menu.setAttribute('aria-hidden', String(!open));
    menu.inert = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (header) header.classList.toggle('menu-open', open);
    document.documentElement.classList.toggle('menu-open', open);

    if (state.lenis) {
      if (open) state.lenis.stop();
      else state.lenis.start();
    }

    if (open) {
      const first = menu.querySelector('a');
      if (first) window.setTimeout(() => first.focus({ preventScroll: true }), 80);
    } else if (restoreFocus) {
      toggle.focus({ preventScroll: true });
    }
  }

  state.closeMenu = setOpen;
  state.menuOpen = () => open;

  toggle.addEventListener('click', () => setOpen(!open));

  menu.querySelectorAll('a').forEach((a) => {
    a.addEventListener('click', () => {
      if (open) setOpen(false, { restoreFocus: false });
    });
  });

  document.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'Tab') {
      const focusables = [toggle, ...Array.from(menu.querySelectorAll('a[href], button:not([disabled])'))];
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      } else if (!focusables.includes(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  // Close the menu if the viewport grows past the mobile breakpoint
  const mq = window.matchMedia('(min-width: 981px)');
  const onChange = (e) => {
    if (e.matches && open) setOpen(false, { restoreFocus: false });
  };
  if (mq.addEventListener) mq.addEventListener('change', onChange);
  else if (mq.addListener) mq.addListener(onChange);
}

/* --------------------------------------------------------------------------
   Tabs (NurseWay screenshots)
   -------------------------------------------------------------------------- */

function initTabs() {
  document.querySelectorAll('[data-tabs]').forEach((root) => {
    const tabs = Array.from(root.querySelectorAll('[role="tab"]'));
    const panels = Array.from(root.querySelectorAll('[data-tab-panel]'));
    if (!tabs.length) return;

    function select(i, focus = false) {
      tabs.forEach((tab, k) => {
        const on = k === i;
        tab.setAttribute('aria-selected', String(on));
        tab.tabIndex = on ? 0 : -1;
        if (on && focus) tab.focus();
      });
      panels.forEach((panel, k) => panel.classList.toggle('is-active', k === i));
    }

    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => select(i));
      tab.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          select((i + 1) % tabs.length, true);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          select((i - 1 + tabs.length) % tabs.length, true);
        } else if (e.key === 'Home') {
          e.preventDefault();
          select(0, true);
        } else if (e.key === 'End') {
          e.preventDefault();
          select(tabs.length - 1, true);
        }
      });
    });

    select(0);
  });
}

/* --------------------------------------------------------------------------
   Copy email address
   -------------------------------------------------------------------------- */

function initCopy() {
  document.querySelectorAll('[data-copy]').forEach((btn) => {
    const label = btn.querySelector('[data-copy-label]') || btn;
    const original = label.textContent;
    let timer = 0;

    btn.addEventListener('click', async () => {
      const text = btn.dataset.copy || '';
      let ok = false;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          ok = true;
        }
      } catch (err) {
        ok = false;
      }
      if (!ok) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          ok = document.execCommand('copy');
        } catch (err) {
          ok = false;
        }
        ta.remove();
      }
      btn.classList.toggle('is-copied', ok);
      label.textContent = ok ? 'copied ✓' : 'press ctrl + c';
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        btn.classList.remove('is-copied');
        label.textContent = original;
      }, 2200);
    });
  });
}

/* --------------------------------------------------------------------------
   Optional generated photographs (drop PNGs into public/assets/images/ and
   set the matching flag to true):
   - sky-photo.png    wide photographic blue sky with clouds (hero + sky moment)
   - meadow-photo.png wide sunlit meadow strip (footer)
   - cloud-wash.png   soft watercolour cloud wash (about background)
   -------------------------------------------------------------------------- */

const OPTIONAL_PHOTOS = {
  skyPhoto: false,
  meadowPhoto: false,
  cloudWash: false,
};

function initOptionalPhotos() {
  const addLayer = (parent, className, src, where = 'beforeend', markClass = '') => {
    if (!parent) return;
    const probe = new Image();
    probe.onload = () => {
      const layer = document.createElement('div');
      layer.className = `photo-layer ${className}`;
      layer.setAttribute('aria-hidden', 'true');
      layer.style.backgroundImage = `url("${src}")`;
      if (where === 'prepend') parent.prepend(layer);
      else parent.appendChild(layer);
      if (markClass) parent.classList.add(markClass);
    };
    probe.src = src;
  };

  if (OPTIONAL_PHOTOS.skyPhoto) {
    addLayer(document.querySelector('.hero__sky'), 'photo-layer--sky', './assets/images/sky-photo.png', 'prepend', 'has-photo');
    addLayer(document.querySelector('.sky-moment__bg'), 'photo-layer--sky-moment', './assets/images/sky-photo.png', 'prepend', 'has-photo');
  }
  if (OPTIONAL_PHOTOS.meadowPhoto) {
    addLayer(document.querySelector('.site-footer__meadow'), 'photo-layer--meadow', './assets/images/meadow-photo.png', 'prepend', 'has-photo');
  }
  if (OPTIONAL_PHOTOS.cloudWash) {
    addLayer(document.querySelector('.about'), 'photo-layer--wash', './assets/images/cloud-wash.png', 'prepend', 'has-photo');
  }
}

/* --------------------------------------------------------------------------
   Three.js scenes (loaded after first paint, code-split)
   -------------------------------------------------------------------------- */

function initScenes() {
  const heroCanvas = document.querySelector('[data-hero-canvas]');
  const skySection = document.querySelector('[data-sky-section]');

  import('./scenes/hero.js')
    .then(({ initHeroScene }) => {
      if (heroCanvas) initHeroScene(heroCanvas);
    })
    .catch((err) => {
      console.warn('Hero scene failed to load', err);
      const hero = document.querySelector('.hero');
      if (hero) hero.classList.add('no-webgl');
    });

  import('./scenes/sky.js')
    .then(({ initSkyScene }) => {
      if (skySection) initSkyScene(skySection);
    })
    .catch((err) => {
      console.warn('Sky scene failed to load', err);
      if (skySection) skySection.classList.add('no-webgl');
    });
}

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */

function boot() {
  initTheme();
  initDoodles();
  initScribbles();
  initReveal();
  initHeader();
  initSmoothScroll();
  initScrollMotion({ lenis: state.lenis });
  initHeroParallax();
  initOptionalPhotos();
  initMenu();
  initTabs();
  initCopy();
  initGalleries();
  initCursor();
  initScenes();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
