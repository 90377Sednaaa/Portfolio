/* Project galleries + shared lightbox dialog */

const pad = (n) => String(n).padStart(2, '0');

function setupGallery(root) {
  const main = root.querySelector('.gallery__main');
  const zoomBtn = root.querySelector('.gallery__zoom');
  const thumbs = Array.from(root.querySelectorAll('.gallery__thumb'));
  const countEl = root.querySelector('[data-gallery-count]');
  const prevBtn = root.querySelector('.gallery__btn--prev');
  const nextBtn = root.querySelector('.gallery__btn--next');
  const label = root.dataset.label || 'Screenshot';

  const items = thumbs.map((thumb, i) => {
    const img = thumb.querySelector('img');
    const raw = thumb.getAttribute('aria-label') || `${label} screenshot ${i + 1}`;
    return {
      src: img ? img.getAttribute('src') : '',
      alt: raw.replace(/^View\s+/i, ''),
    };
  });

  if (!main || items.length === 0) return null;

  let index = 0;
  let swapTimer = 0;
  const preloaded = new Set();

  // Keep the active thumb in view by scrolling the thumb strip itself, horizontally.
  // (scrollIntoView on the thumb would also scroll the page vertically and sideways
  // whenever the strip is not actually scrollable — that made the whole layout jump.)
  function revealThumb(thumb) {
    const strip = thumb.closest('.gallery__thumbs');
    if (!strip) return;
    const max = strip.scrollWidth - strip.clientWidth;
    if (max <= 1) return;
    const sRect = strip.getBoundingClientRect();
    const tRect = thumb.getBoundingClientRect();
    const target = strip.scrollLeft + (tRect.left - sRect.left) - (strip.clientWidth - tRect.width) / 2;
    strip.scrollTo({ left: Math.max(0, Math.min(target, max)), behavior: 'smooth' });
  }

  function preload(src) {
    if (!src || preloaded.has(src)) return;
    preloaded.add(src);
    const im = new Image();
    im.src = src;
  }

  function show(i, opts = {}) {
    const len = items.length;
    index = ((i % len) + len) % len;
    const item = items[index];

    window.clearTimeout(swapTimer);
    main.classList.add('is-switching');
    swapTimer = window.setTimeout(
      () => {
        main.src = item.src;
        main.alt = item.alt;
        main.classList.remove('is-switching');
      },
      main.complete && main.getAttribute('src') === item.src ? 0 : 130
    );

    thumbs.forEach((t, k) => {
      const active = k === index;
      t.classList.toggle('is-active', active);
      if (active) {
        t.setAttribute('aria-current', 'true');
        if (opts.revealThumb) revealThumb(t);
      } else {
        t.removeAttribute('aria-current');
      }
    });

    if (countEl) countEl.textContent = `${pad(index + 1)} / ${pad(len)}`;
    preload(items[(index + 1) % len].src);
    preload(items[(index - 1 + len) % len].src);
  }

  thumbs.forEach((thumb, i) => {
    thumb.addEventListener('click', () => show(i));
  });
  if (prevBtn) prevBtn.addEventListener('click', () => show(index - 1, { revealThumb: true }));
  if (nextBtn) nextBtn.addEventListener('click', () => show(index + 1, { revealThumb: true }));

  root.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      show(index - 1, { revealThumb: true });
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      show(index + 1, { revealThumb: true });
    }
  });

  // Swipe on touch devices
  let touchX = 0;
  let touchY = 0;
  root.addEventListener(
    'touchstart',
    (e) => {
      const t = e.changedTouches[0];
      touchX = t.clientX;
      touchY = t.clientY;
    },
    { passive: true }
  );
  root.addEventListener(
    'touchend',
    (e) => {
      const t = e.changedTouches[0];
      const dx = t.clientX - touchX;
      const dy = t.clientY - touchY;
      if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        show(index + (dx < 0 ? 1 : -1), { revealThumb: true });
      }
    },
    { passive: true }
  );

  show(0);

  return {
    root,
    items,
    zoomBtn,
    get index() {
      return index;
    },
    show,
    preloadNeighbors() {
      preload(items[1] ? items[1].src : '');
    },
  };
}

export function initGalleries() {
  const galleries = Array.from(document.querySelectorAll('[data-gallery]'))
    .map(setupGallery)
    .filter(Boolean);

  const dialog = document.querySelector('[data-lightbox]');
  if (!dialog) return;

  const img = dialog.querySelector('[data-lightbox-img]');
  const count = dialog.querySelector('[data-lightbox-count]');
  const prevBtn = dialog.querySelector('[data-lightbox-prev]');
  const nextBtn = dialog.querySelector('[data-lightbox-next]');
  const closeBtn = dialog.querySelector('[data-lightbox-close]');

  let activeGallery = null;
  let singleItems = null;
  let index = 0;

  function currentItems() {
    return activeGallery ? activeGallery.items : singleItems;
  }

  function render() {
    const items = currentItems();
    if (!items || !items.length) return;
    const item = items[index];
    img.src = item.src;
    img.alt = item.alt;
    const multi = Boolean(activeGallery) && items.length > 1;
    prevBtn.hidden = !multi;
    nextBtn.hidden = !multi;
    count.textContent = activeGallery && items.length > 1 ? `${pad(index + 1)} / ${pad(items.length)}` : '';
  }

  function openGallery(gallery, i) {
    activeGallery = gallery;
    singleItems = null;
    index = i;
    render();
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  function openSingle(src, alt) {
    activeGallery = null;
    singleItems = [{ src, alt: alt || 'Certificate' }];
    index = 0;
    render();
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  function step(dir) {
    if (!activeGallery) return;
    activeGallery.show(activeGallery.index + dir);
    index = activeGallery.index;
    render();
  }

  function close() {
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }

  galleries.forEach((gallery) => {
    if (!gallery.zoomBtn) return;
    gallery.zoomBtn.addEventListener('click', () => {
      openGallery(gallery, gallery.index);
    });
  });

  document.querySelectorAll('[data-lightbox-src]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openSingle(btn.dataset.lightboxSrc, btn.dataset.lightboxAlt);
    });
  });

  if (closeBtn) closeBtn.addEventListener('click', close);
  if (prevBtn) prevBtn.addEventListener('click', () => step(-1));
  if (nextBtn) nextBtn.addEventListener('click', () => step(1));

  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) close();
  });

  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      step(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      step(1);
    }
  });

  // Preload the first neighbor of each gallery after load, when idle
  window.addEventListener(
    'load',
    () => {
      const run = () => galleries.forEach((g) => g.preloadNeighbors());
      if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 2500 });
      else setTimeout(run, 800);
    },
    { once: true }
  );
}
