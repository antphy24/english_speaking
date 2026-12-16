import { Check, ChevronsUpDown, School } from 'lucide-react';
import { Dropdown } from '../UI/Dropdown';
import { chooseStudent } from '../../utils/me';

const rowClass = 'flex h-9 w-full min-w-0 items-center gap-3 rounded-[10px] px-2.5 text-sm text-ink-muted';

/**
 * The student's class at the sidebar's foot. With more than one class it opens a list to switch: the pick is
 * remembered on this device (as on the sign-in page) and the page reloads, so new scores count for that class.
 */
export function ClassSwitcher({ student, classes, rail = false }) {
  const name = student?.class?.class_name || 'Classroom';
  const icon = <School className="w-[18px] h-[18px] shrink-0 text-ink-subtle" aria-hidden="true" />;

  if (!classes || classes.length < 2) {
    return (
      <div title={`Class: ${name}`} className={rail ? 'flex h-9 w-10 items-center justify-center' : rowClass}>
        {icon}
        <span className={rail ? 'sr-only' : 'truncate'}>{name}</span>
      </div>
    );
  }

  const pick = (id) => {
    if (id === student?.id) return;
    chooseStudent(id);
    window.location.reload();
  };

  return (
    <Dropdown
      className={rail ? '' : 'w-full min-w-0'}
      placement={rail ? 'right' : 'above'}
      triggerLabel={`Class: ${name}. Switch class`}
      triggerClassName={`${
        rail ? 'flex h-9 w-10 items-center justify-center' : `${rowClass} text-left`
      } transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand`}
      trigger={
        <>
          {icon}
          {!rail && (
            <>
              <span className="min-w-0 flex-1 truncate">{name}</span>
              <ChevronsUpDown className="w-4 h-4 shrink-0 text-ink-subtle" aria-hidden="true" />
            </>
          )}
        </>
      }
    >
      <div className="px-3 pt-2 pb-1 text-xs font-medium text-ink-subtle">Your practice counts for this class</div>
      {classes.map((s) => {
        const current = s.id === student?.id;
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => pick(s.id)}
            aria-current={current ? 'true' : undefined}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink"
          >
            <span className="min-w-0 flex-1 truncate">{s.class?.class_name || 'Classroom'}</span>
            {current && <Check className="w-4 h-4 text-brand" aria-hidden="true" />}
          </button>
        );
      })}
    </Dropdown>
  );
}

export default ClassSwitcher;
