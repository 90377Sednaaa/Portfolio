import '@fontsource/eb-garamond/400.css';
import '@fontsource/eb-garamond/400-italic.css';
import '@fontsource/eb-garamond/500.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './style.css';

import { initScribbleEngine, initHeroVoidScribble } from './scribbles.js';
import { initGalleries } from './gallery.js';
import { initCreativeMotion } from './motion.js';

/* --------------------------------------------------------------------------
   Header surface adapter + scroll spy
   -------------------------------------------------------------------------- */
function initHeader() {
  const header = document.querySelector('[data-header]');
  if (!header) return;

  const navLinks = Array.from(document.querySelectorAll('[data-nav-link]'));
  const surfaces = Array.from(document.querySelectorAll('[data-surface]')).filter((el) => el !== header);
  const sectionIds = ['work', 'experience', 'about', 'lab', 'contact'];
  let ticking = false;

  function update() {
    ticking = false;
    const y = window.scrollY || 0;
    const headerProbe = y + 32;

    // Match header contrast cleanly to the section directly beneath it
    let surface = 'dark';
    for (const el of surfaces) {
      const top = el.offsetTop;
      const bottom = top + el.offsetHeight;
      if (headerProbe >= top && headerProbe < bottom) {
        surface = el.dataset.surface || 'dark';
        break;
      }
    }
    header.dataset.surface = surface;

    // Active nav highlight
    const probe = y + window.innerHeight * 0.35;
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
   Mobile menu
   -------------------------------------------------------------------------- */
function initMenu() {
  const toggle = document.querySelector('[data-menu-toggle]');
  const menu = document.querySelector('[data-menu]');
  const header = document.querySelector('[data-header]');
  if (!toggle || !menu) return;

  let open = false;
  menu.inert = true;

  function setOpen(next) {
    if (next === open) return;
    open = next;
    menu.classList.toggle('is-open', open);
    menu.setAttribute('aria-hidden', String(!open));
    menu.inert = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (header) header.classList.toggle('menu-open', open);
    document.body.style.overflow = open ? 'hidden' : '';
  }

  toggle.addEventListener('click', () => setOpen(!open));
  menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => setOpen(false)));
  document.addEventListener('keydown', (e) => {
    if (open && e.key === 'Escape') setOpen(false);
  });
}

/* --------------------------------------------------------------------------
   NurseWay screenshot tabs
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
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          select((i + 1) % tabs.length, true);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          select((i - 1 + tabs.length) % tabs.length, true);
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
      } catch {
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
        } catch {
          ok = false;
        }
        ta.remove();
      }
      btn.classList.toggle('is-copied', ok);
      label.textContent = ok ? 'copied' : 'ctrl+c';
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        btn.classList.remove('is-copied');
        label.textContent = original;
      }, 2000);
    });
  });
}

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */
function boot() {
  const seedDisplays = Array.from(document.querySelectorAll('[data-seed-display]'));
  const reseedBtns = Array.from(document.querySelectorAll('[data-reseed]'));
  let labController = null;
  let heroScribble = null;

  const scribble = initScribbleEngine({
    onSeedChange: (seed, label) => {
      seedDisplays.forEach((el) => {
        el.textContent = label;
      });
      if (heroScribble) heroScribble.reseed(seed);
      if (labController) labController.reseed(seed);
    },
  });

  heroScribble = initHeroVoidScribble(document.querySelector('[data-hero-scribble]'), {
    initialSeed: scribble.getSeed(),
    onClickReseed: () => scribble.reseed(),
  });

  reseedBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      btn.classList.remove('is-spinning');
      void btn.offsetWidth;
      btn.classList.add('is-spinning');
      scribble.reseed();
    });
  });

  // Lazy-load Three.js Experimental Lab only when scrolled close to view
  const labEl = document.querySelector('[data-nurture-lab]');
  if (labEl) {
    let loaded = false;
    const mountLab = () => {
      if (loaded) return;
      loaded = true;
      import('./nurture-lab.js')
        .then(({ initNurtureLab }) => {
          labController = initNurtureLab(labEl, { initialSeed: scribble.getSeed() });
        })
        .catch(() => {
          labEl.classList.add('is-fallback');
        });
    };

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            io.disconnect();
            mountLab();
          }
        },
        { rootMargin: '320px 0px' }
      );
      io.observe(labEl);
    } else {
      mountLab();
    }
  }

  initHeader();
  initMenu();
  initTabs();
  initCopy();
  initGalleries();
  initCreativeMotion();

  // Trigger single load entrance
  window.requestAnimationFrame(() => {
    document.documentElement.classList.add('is-entered');
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
