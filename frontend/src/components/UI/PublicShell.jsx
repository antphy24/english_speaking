import { FamilyBar } from './FamilyBar';
import { ThemeToggle } from './ThemeToggle';
import { InstituteLine } from './Logo';

/**
 * Pages outside the sidebar (sign-in steps, scorer log in, page not found): the family bar and the light/dark switch
 * in a slim top bar, the same height as the app's phone top bar, and the page in a narrow centred column.
 */
export function PublicShell({ onHome, width = 'max-w-[420px]', children }) {
  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 sm:px-4">
        <FamilyBar onHome={onHome} />
        <div className="ml-auto">
          <ThemeToggle />
        </div>
      </header>
      <main className="flex flex-1 flex-col items-center px-4 py-10 sm:py-16">
        <div className={`w-full ${width} flex-1 flex flex-col`}>{children}</div>
        <InstituteLine className="pt-6" />
      </main>
    </div>
  );
}

export default PublicShell;
