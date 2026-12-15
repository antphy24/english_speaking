import { useCallback, useSyncExternalStore } from 'react';

// Light is the default. The choice is remembered on this device only.
// index.html applies a saved "dark" choice before the page paints.
const KEY = 'hrefspeak-theme';

export function getTheme() {
  try {
    return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* private mode or blocked storage: the choice just won't be remembered */
  }
}

// Every toggle on the page follows the class on <html>, so two toggles (top bar and sidebar) never disagree.
function subscribe(onChange) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}
const readTheme = () => (document.documentElement.classList.contains('dark') ? 'dark' : 'light');

/** `const [theme, toggleTheme] = useTheme();` */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, readTheme, () => 'light');
  const toggle = useCallback(() => applyTheme(readTheme() === 'dark' ? 'light' : 'dark'), []);
  return [theme, toggle];
}
