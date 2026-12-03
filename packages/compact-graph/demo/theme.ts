// Shared theme state for the demo: starts light; the button toggles dark.
type Mode = 'light' | 'dark';

const listeners = new Set<(mode: Mode) => void>();
let mode: Mode = 'light';

export function currentTheme(): Mode {
  return mode;
}

export function onTheme(fn: (mode: Mode) => void): void {
  listeners.add(fn);
}

document.getElementById('theme')?.addEventListener('click', () => {
  mode = mode === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = mode;
  for (const fn of listeners) fn(mode);
});
