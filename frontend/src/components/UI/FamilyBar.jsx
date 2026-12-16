import { Mark, Wordmark, InstituteMark } from './Logo';

/**
 * The HreF family bar, the same in every HreF app: the institute mark back to the portal (the app switcher), a
 * hairline, then the HreFSpeak lockup. With `onHome` the lockup is a button to the app's first page.
 */
export function FamilyBar({ onHome }) {
  const lockup = (
    <>
      <Mark className="w-8 h-8" />
      <Wordmark className="text-lg" />
    </>
  );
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
      {onHome ? (
        <button
          type="button"
          onClick={onHome}
          aria-label="HreFSpeak home"
          className="inline-flex items-center gap-2 rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          {lockup}
        </button>
      ) : (
        <span className="inline-flex items-center gap-2">{lockup}</span>
      )}
    </div>
  );
}

export default FamilyBar;
