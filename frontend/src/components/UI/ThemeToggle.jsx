import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../utils/theme';

/** The 36px light/dark button that sits beside the account in every HreF app's sidebar and phone top bar. */
export function ThemeToggle() {
  const [theme, toggleTheme] = useTheme();
  const dark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={dark ? 'Light mode' : 'Dark mode'}
      className="flex w-9 h-9 shrink-0 items-center justify-center rounded-[10px] border border-line bg-surface text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
    >
      {dark ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
    </button>
  );
}

export default ThemeToggle;
