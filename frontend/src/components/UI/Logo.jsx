import React from 'react';

/**
 * HreFSpeak mark: the HreF "Link" mark with a microphone in its orange square
 * (master files live in the href-institute repo under brand/), with optional wordmark.
 * The outline square follows the ink token, so it adapts to dark mode; the square's colour is the fixed logo colour.
 *   <Logo />            mark + name
 *   <Logo size="lg" />  bigger, for sign-in pages
 *   <Logo markOnly />
 */
const SIZES = {
  sm: { mark: 'w-8 h-8', text: 'text-base' },
  md: { mark: 'w-9 h-9', text: 'text-lg' },
  lg: { mark: 'w-[52px] h-[52px]', text: 'text-2xl' },
};

export function Mark({ className = '' }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={`shrink-0 ${className}`}>
      <rect x="12" y="12" width="30" height="30" rx="8" fill="none" style={{ stroke: "rgb(var(--c-ink))" }} strokeWidth="5.5" />
      <rect x="24" y="24" width="30" height="30" rx="8" fill="#d9541e" />
      <g transform="translate(39 39) scale(0.75) translate(-12 -12)" fill="none" stroke="#ffffff" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19v3" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><rect x="9" y="2" width="6" height="13" rx="3" /></g>
    </svg>
  );
}

/** "HreFSpeak" with "HreF" in the text colour and "Speak" in the brand colour. */
export function Wordmark({ className = '' }) {
  return (
    <span className={className}>
      <span className="text-ink">HreF</span>
      <span className="text-brand-ink">Speak</span>
    </span>
  );
}

export function Logo({ size = 'md', markOnly = false, className = '' }) {
  const s = SIZES[size] || SIZES.md;
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <Mark className={s.mark} />
      {markOnly ? (
        <span className="sr-only">HreFSpeak</span>
      ) : (
        <Wordmark className={`${s.text} font-bold tracking-tight`} />
      )}
    </span>
  );
}

export default Logo;
