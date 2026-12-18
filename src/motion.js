/* ==========================================================================
   Creative Motion & Cursor-Highlight Text Choreography
   --------------------------------------------------------------------------
   - [data-hl]       Cursor-sweep inverted text highlight (white on dark /
                     black on light) with animated selection caret on reveal
                     and interactive hover sweep.
   - [data-hl-hold]  Sweeps and holds an inverted cursor highlight on key
                     accent phrases.
   - [data-reveal]   Smooth staggered kinetic entrance for rows & media.
   - [data-portal]   Subtle inner-image scroll parallax so photos act like
                     physical windows/portals.
   - Magnetic buttons + refined minimal crosshair/I-beam custom pointer.
   ========================================================================== */

export function initCreativeMotion() {
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isFinePointer = window.matchMedia('(pointer: fine)').matches;

  /* ------------------------------------------------------------------------
     1. Cursor-Highlight Text ([data-hl] & [data-hl-hold])
     ------------------------------------------------------------------------ */
  const hlEls = Array.from(document.querySelectorAll('[data-hl], [data-hl-hold]'));

  hlEls.forEach((el) => {
    const text = el.textContent;
    el.textContent = '';

    const wrap = document.createElement('span');
    wrap.className = 'hl-wrap';

    const base = document.createElement('span');
    base.className = 'hl-base';
    base.textContent = text;

    const inv = document.createElement('span');
    inv.className = 'hl-inv';
    inv.setAttribute('aria-hidden', 'true');
    inv.textContent = text;

    const caret = document.createElement('span');
    caret.className = 'hl-caret';
    caret.setAttribute('aria-hidden', 'true');

    wrap.append(base, inv, caret);
    el.appendChild(wrap);
  });

  if (prefersReduced || !('IntersectionObserver' in window)) {
    hlEls.forEach((el) => el.classList.add('is-hl-done'));
    document.querySelectorAll('[data-reveal]').forEach((el) => el.classList.add('is-in'));
    return;
  }

  const hlObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        el.classList.add('is-hl-sweep');
        hlObserver.unobserve(el);
      });
    },
    { threshold: 0.25, rootMargin: '0px 0px -6% 0px' }
  );

  hlEls.forEach((el, idx) => {
    if (el.closest('.hero')) {
      window.setTimeout(() => el.classList.add('is-hl-sweep'), 160 + idx * 140);
    } else {
      hlObserver.observe(el);
    }
  });

  /* ------------------------------------------------------------------------
     2. Staggered Kinetic Scroll Reveals ([data-reveal])
     ------------------------------------------------------------------------ */
  const revealEls = Array.from(document.querySelectorAll('[data-reveal]'));
  const revealObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        revealObserver.unobserve(entry.target);
      });
    },
    { threshold: 0.12, rootMargin: '0px 0px -5% 0px' }
  );
  revealEls.forEach((el) => revealObserver.observe(el));

  /* ------------------------------------------------------------------------
     3. Portal Window Depth Parallax (.portal img)
     ------------------------------------------------------------------------ */
  const portals = Array.from(document.querySelectorAll('.portal'));
  let pTick = false;

  function updatePortals() {
    pTick = false;
    const vh = window.innerHeight || 900;
    for (const box of portals) {
      const img = box.querySelector('img');
      if (!img) continue;
      const rect = box.getBoundingClientRect();
      if (rect.bottom < -120 || rect.top > vh + 120) continue;
      // Normalized -1 (bottom of screen) -> +1 (top of screen)
      const norm = ((rect.top + rect.height * 0.5) / vh - 0.5) * 2;
      const shift = Math.max(-22, Math.min(22, norm * 18));
      img.style.setProperty('--portal-y', `${shift.toFixed(1)}px`);
    }
  }

  function requestPortalUpdate() {
    if (!pTick) {
      pTick = true;
      window.requestAnimationFrame(updatePortals);
    }
  }

  window.addEventListener('scroll', requestPortalUpdate, { passive: true });
  window.addEventListener('resize', requestPortalUpdate, { passive: true });
  updatePortals();

  /* ------------------------------------------------------------------------
     4. Subtle Magnetic Pull on Primary Buttons & Minimal Creative Cursor
     ------------------------------------------------------------------------ */
  if (!isFinePointer) return;

  document.querySelectorAll('.btn, .seed-btn').forEach((btn) => {
    btn.addEventListener('pointermove', (e) => {
      const r = btn.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width * 0.5)) * 0.14;
      const dy = (e.clientY - (r.top + r.height * 0.5)) * 0.18;
      btn.style.setProperty('--mx', `${dx.toFixed(1)}px`);
      btn.style.setProperty('--my', `${dy.toFixed(1)}px`);
    });
    btn.addEventListener('pointerleave', () => {
      btn.style.setProperty('--mx', '0px');
      btn.style.setProperty('--my', '0px');
    });
  });

  // Minimal difference-blended crosshair / I-beam reticle
  const reticle = document.createElement('div');
  reticle.className = 'nurture-reticle';
  reticle.setAttribute('aria-hidden', 'true');
  document.body.appendChild(reticle);

  const cur = { x: -100, y: -100, tx: -100, ty: -100, shown: false };

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      cur.tx = e.clientX;
      cur.ty = e.clientY;
      if (!cur.shown) {
        cur.x = cur.tx;
        cur.y = cur.ty;
        cur.shown = true;
        reticle.classList.add('is-visible');
      }

      const target = e.target;
      const isText = Boolean(target.closest('[data-hl], [data-hl-hold]'));
      const isOrbit = Boolean(target.closest('[data-lab-canvas]'));
      const isAction = Boolean(target.closest('a, button, [role="tab"], [data-hero-scribble]'));

      reticle.classList.toggle('is-text', isText);
      reticle.classList.toggle('is-orbit', isOrbit && !isAction);
      reticle.classList.toggle('is-action', isAction && !isText);
    },
    { passive: true }
  );

  window.addEventListener('pointerleave', () => {
    cur.shown = false;
    reticle.classList.remove('is-visible');
  });

  function loopReticle() {
    window.requestAnimationFrame(loopReticle);
    if (!cur.shown) return;
    cur.x += (cur.tx - cur.x) * 0.24;
    cur.y += (cur.ty - cur.y) * 0.24;
    reticle.style.transform = `translate3d(${cur.x.toFixed(1)}px, ${cur.y.toFixed(1)}px, 0)`;
  }
  window.requestAnimationFrame(loopReticle);
}
