import { ChevronsUpDown, KeyRound, LogOut } from 'lucide-react';
import { Dropdown } from './Dropdown';

function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

const badgeClass = 'flex w-9 h-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface-muted text-xs font-semibold text-ink';

/**
 * The signed-in person, as in the other HreF apps; the menu holds their details, Change password and Log out.
 * `row` is the sidebar's foot (badge, name, role; menu opens upwards), `rail` the badge alone in the collapsed
 * sidebar (menu opens to its right), `badge` the round badge of the phone top bar.
 */
export function AccountMenu({ name = '', role, changePasswordHref, onSignOut, variant = 'badge' }) {
  const row = variant === 'row';
  return (
    <Dropdown
      align={variant === 'badge' ? 'end' : 'start'}
      className={row ? 'w-full min-w-0' : ''}
      triggerLabel={`Account: ${name}`}
      panelClassName={row ? 'top-auto bottom-full mt-0 mb-2' : variant === 'rail' ? 'top-auto bottom-0 left-full mt-0 ml-3' : ''}
      triggerClassName={
        row
          ? 'flex w-full min-w-0 items-center gap-2.5 rounded-[10px] p-1.5 text-left transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand'
          : `${badgeClass} transition-colors hover:bg-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand`
      }
      trigger={
        row ? (
          <>
            <span aria-hidden="true" className={badgeClass}>{initials(name)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-ink">{name}</span>
              <span className="block truncate text-xs text-ink-subtle">{role}</span>
            </span>
            <ChevronsUpDown className="w-4 h-4 shrink-0 text-ink-subtle" aria-hidden="true" />
          </>
        ) : (
          <span aria-hidden="true">{initials(name)}</span>
        )
      }
    >
      <div className="px-3 py-2">
        <div className="truncate text-sm font-semibold text-ink">{name}</div>
        <div className="mt-0.5 text-xs text-ink-subtle">{role}</div>
      </div>
      <div className="my-1 border-t border-line" />
      {/* One password for every HreF app, so the portal's page changes it everywhere. */}
      {changePasswordHref && (
        <a
          href={changePasswordHref}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink"
        >
          <KeyRound className="w-4 h-4" aria-hidden="true" />
          Change password
        </a>
      )}
      {onSignOut && (
        <button
          type="button"
          onClick={onSignOut}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          Log out
        </button>
      )}
    </Dropdown>
  );
}

export default AccountMenu;
