import './theme.css';

const STORAGE_KEY = 'lm-theme';
const root = document.documentElement;
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const THEME_COLOR = { light: '#2b66ac', dark: '#0c1422' };

function readStored() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch (err) {
    return null;
  }
}

function writeStored(theme) {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch (err) {
    /* storage unavailable — the choice still applies for this visit */
  }
}

function systemTheme() {
  return systemDark.matches ? 'dark' : 'light';
}

let preference = readStored();
let current = preference || systemTheme();
let switchTimer = 0;

function syncControls() {
  const dark = current === 'dark';
  const label = dark ? 'Switch to light theme' : 'Switch to dark theme';
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(dark));
    btn.setAttribute('aria-label', label);
  });
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLOR[current]);
}

function applyTheme(theme, { animate = false } = {}) {
  current = theme;
  if (animate && !reducedMotion.matches) {
    root.classList.add('theme-switching');
    window.clearTimeout(switchTimer);
    switchTimer = window.setTimeout(() => root.classList.remove('theme-switching'), 480);
  }
  root.dataset.theme = theme;
  syncControls();
}

export function initTheme() {
  // The inline <head> script sets the initial data-theme to avoid a flash;
  // re-apply here so the controls and meta theme-color stay in sync.
  applyTheme(preference || systemTheme());

  document.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-theme-toggle]');
    if (!btn) return;
    preference = current === 'dark' ? 'light' : 'dark';
    writeStored(preference);
    applyTheme(preference, { animate: true });
  });

  const onSystemChange = () => {
    if (!preference) applyTheme(systemTheme(), { animate: true });
  };
  if (systemDark.addEventListener) systemDark.addEventListener('change', onSystemChange);
  else if (systemDark.addListener) systemDark.addListener(onSystemChange);
}
