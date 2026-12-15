import { useEffect, useRef, useState } from 'react';
import { Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { Mark, Wordmark, InstituteMark } from './Logo';
import { AccountMenu } from './AccountMenu';
import { ThemeToggle } from './ThemeToggle';

/**
 * The HreF family sidebar, the same as HreFCode, HreFAstro, HreFClass and HreFTrack: 15rem wide, collapses to a
 * 4.25rem icon rail (remembered on this device), a drawer behind a menu button on phones and tablets.
 *
 *   <SidebarShell
 *     groups={[{ items: [{ key: 'today', label: 'Today', icon: Sun }] }, { label: 'Classes', items: [...] }]}
 *     footerItems={[{ key: 'teachers', label: 'Teachers', icon: Shield }]}   up to two app-specific rows
 *     footerNote={<AIStatusRow />}
 *     activeKey={tab} onSelect={setTab} home="today"
 *     account={{ name, role: 'Teacher', changePasswordHref, onSignOut }}
 *     storageKey="hrefspeak-teacher-sidebar"
 *   >...page...</SidebarShell>
 *
 * A nav item can carry `count` (a number) and `countLabel` (what the number means, read out to screen readers).
 */
const iconButton =
  'flex w-9 h-9 shrink-0 items-center justify-center rounded-[10px] text-ink-subtle transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand';

function readCollapsed(key) {
  try {
    return localStorage.getItem(key) === 'collapsed';
  } catch {
    return false;
  }
}

/** Institute mark back to the portal (the app switcher), a hairline, then the HreFSpeak lockup. */
function FamilyBar({ onHome }) {
  return (
    <div className="flex shrink-0 items-center gap-2.5">
      <a
        href="https://href.institute"
        aria-label="All HreF apps"
        title="All HreF apps"
        className="flex w-9 h-9 items-center justify-center rounded-[10px] text-ink transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <InstituteMark className="w-6 h-6" />
      </a>
      <span aria-hidden="true" className="h-5 w-px bg-line" />
      <button
        type="button"
        onClick={onHome}
        aria-label="HreFSpeak home"
        className="inline-flex items-center gap-2 rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <Mark className="w-8 h-8" />
        <Wordmark className="text-lg" />
      </button>
    </div>
  );
}

function NavRow({ item, rail, active, onSelect }) {
  const Icon = item.icon;
  const count = item.count > 0 ? item.count : 0;
  return (
    <button
      type="button"
      onClick={() => onSelect?.(item.key)}
      aria-current={active ? 'page' : undefined}
      className={`group/item relative flex h-9 items-center gap-3 rounded-[10px] text-sm text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
        rail ? 'w-10 justify-center' : 'w-full px-2.5'
      } ${
        active
          ? 'bg-surface-muted font-semibold text-ink before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-brand'
          : 'font-medium text-ink-muted hover:bg-surface-muted hover:text-ink'
      }`}
    >
      {Icon && <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-ink' : 'text-ink-subtle group-hover/item:text-ink'}`} aria-hidden="true" />}
      <span className={rail ? 'sr-only' : 'min-w-0 flex-1 truncate'}>{item.label}</span>
      {count > 0 &&
        (rail ? (
          <span aria-hidden="true" className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-warning ring-2 ring-surface" />
        ) : (
          <span aria-hidden="true" title={item.countLabel} className="min-w-5 rounded-full bg-warning-tint px-1.5 text-center text-xs leading-5 font-semibold text-warning tabular-nums">
            {count > 99 ? '99+' : count}
          </span>
        ))}
      {count > 0 && item.countLabel && <span className="sr-only">: {item.countLabel}</span>}
      {rail && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-full z-50 ml-3 -translate-y-1/2 rounded-md bg-ink px-2 py-1 text-xs font-medium whitespace-nowrap text-surface opacity-0 shadow-pop transition-opacity group-hover/item:opacity-100 group-focus-visible/item:opacity-100"
        >
          {item.label}
          {count > 0 && item.countLabel ? ` · ${item.countLabel}` : ''}
        </span>
      )}
    </button>
  );
}

function SidebarBody({ groups, footerItems, footerNote, activeKey, onSelect, home, account, rail, action, navLabel }) {
  return (
    <>
      {rail ? (
        <div className="flex shrink-0 flex-col items-center gap-1 pt-3.5 pb-2">
          <a
            href="https://href.institute"
            aria-label="All HreF apps"
            title="All HreF apps"
            className="flex w-9 h-9 items-center justify-center rounded-[10px] text-ink transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <InstituteMark className="w-6 h-6" />
          </a>
          {action}
        </div>
      ) : (
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 pr-3 pl-3.5">
          <FamilyBar onHome={() => onSelect?.(home)} />
          {action}
        </div>
      )}

      {/* min-h-0 lets the list shrink and scroll, so the account row at the foot always stays on screen. */}
      <nav aria-label={navLabel} className={`min-h-0 flex-1 px-3 pb-3 ${rail ? 'flex flex-col items-center' : 'overflow-y-auto'}`}>
        {groups.map((group, i) => (
          <div key={group.label || 'main'} className={rail ? 'flex flex-col items-center' : ''}>
            {i > 0 ? (
              rail ? (
                <div aria-hidden="true" className="mx-auto my-2.5 h-px w-6 bg-line" />
              ) : (
                <div className="px-2.5 pt-4 pb-1 text-xs font-medium text-ink-subtle">{group.label}</div>
              )
            ) : (
              <div className="h-2" />
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.key}>
                  <NavRow item={item} rail={rail} active={item.key === activeKey} onSelect={onSelect} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className={`shrink-0 space-y-1 border-t border-line p-3 ${rail ? 'flex flex-col items-center' : ''}`}>
        {footerItems?.map((item) => (
          <NavRow key={item.key} item={item} rail={rail} active={item.key === activeKey} onSelect={onSelect} />
        ))}
        {footerNote && (typeof footerNote === 'function' ? footerNote({ rail }) : footerNote)}
        {account && (
          <div className={`flex items-center gap-1.5 ${rail ? 'flex-col' : ''}`}>
            <div className={rail ? 'min-w-0' : 'min-w-0 flex-1'}>
              <AccountMenu {...account} variant={rail ? 'rail' : 'row'} />
            </div>
            <ThemeToggle />
          </div>
        )}
      </div>
    </>
  );
}

export function SidebarShell({
  groups = [],
  footerItems = [],
  footerNote,
  activeKey,
  onSelect,
  home,
  account,
  storageKey = 'hrefspeak-sidebar',
  navLabel = 'Main navigation',
  maxWidth = 'max-w-6xl',
  children,
}) {
  const [collapsed, setCollapsed] = useState(() => readCollapsed(storageKey));
  const [drawer, setDrawer] = useState(false);
  const closeButton = useRef(null);
  const menuButton = useRef(null);

  useEffect(() => {
    if (!drawer) return undefined;
    const button = menuButton.current;
    closeButton.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') setDrawer(false);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      button?.focus();
    };
  }, [drawer]);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(storageKey, next ? 'collapsed' : 'expanded');
    } catch {
      /* not remembered in private mode */
    }
  };

  // Picking a page in the drawer closes it.
  const select = (key) => {
    setDrawer(false);
    onSelect?.(key);
  };

  const bodyProps = { groups, footerItems, footerNote, activeKey, home, account, navLabel };

  return (
    <div className="min-h-screen bg-canvas text-ink lg:flex">
      {/* Phones and tablets: a slim top bar with a menu button. */}
      <header className="sticky top-0 z-40 flex h-14 w-full items-center gap-2 border-b border-line bg-surface px-3 lg:hidden">
        <button
          ref={menuButton}
          type="button"
          onClick={() => setDrawer(true)}
          aria-label="Open menu"
          aria-expanded={drawer}
          aria-controls="app-drawer"
          className={iconButton}
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </button>
        <FamilyBar onHome={() => onSelect?.(home)} />
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          {account && <AccountMenu {...account} variant="badge" />}
        </div>
      </header>

      <div id="app-drawer" role="dialog" aria-modal="true" aria-label="Menu" className={`fixed inset-0 z-50 lg:hidden ${drawer ? 'visible' : 'invisible'}`}>
        <div
          aria-hidden="true"
          onClick={() => setDrawer(false)}
          className={`absolute inset-0 bg-ink/30 motion-safe:transition-opacity motion-safe:duration-150 ${drawer ? 'opacity-100' : 'opacity-0'}`}
        />
        <div
          className={`absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-line bg-surface shadow-pop motion-safe:transition-transform motion-safe:duration-150 ${
            drawer ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <SidebarBody
            {...bodyProps}
            onSelect={select}
            rail={false}
            action={
              <button ref={closeButton} type="button" onClick={() => setDrawer(false)} aria-label="Close menu" className={iconButton}>
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            }
          />
        </div>
      </div>

      {/* Laptops: the sidebar. */}
      <aside
        aria-label="Sidebar"
        data-app-sidebar={collapsed ? 'collapsed' : 'expanded'}
        className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-line bg-surface lg:flex motion-safe:transition-[width] motion-safe:duration-150 ${
          collapsed ? 'w-[4.25rem]' : 'w-60'
        }`}
      >
        <SidebarBody
          {...bodyProps}
          onSelect={onSelect}
          rail={collapsed}
          action={
            <button
              type="button"
              onClick={toggle}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!collapsed}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={iconButton}
            >
              {collapsed ? <PanelLeftOpen className="w-[18px] h-[18px]" aria-hidden="true" /> : <PanelLeftClose className="w-[18px] h-[18px]" aria-hidden="true" />}
            </button>
          }
        />
      </aside>

      <main className="flex-1 min-w-0">
        <div className={`w-full ${maxWidth} mx-auto px-4 py-6 md:px-10 md:py-10`}>{children}</div>
      </main>
    </div>
  );
}

export default SidebarShell;
