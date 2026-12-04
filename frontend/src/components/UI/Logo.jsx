import React from 'react';

/**
 * HreFSpeak mark: the HreF linked-tiles mark with the sound bars in its brass meeting space
 * (master files live in the href-institute repo under brand/), with optional wordmark.
 * The back ring follows the brand token and the front ring the ink token, so it adapts to dark mode.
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
      <path d="M30 23H41V34A7 7 0 0 1 34 41H23V30A7 7 0 0 1 30 23Z" fill="#e0a85a" />
      <g transform="translate(32 32) scale(.78)" fill="#1b2438"><rect x="-7.5" y="-5" width="3.6" height="10" rx="1.8" /><rect x="-1.8" y="-9.5" width="3.6" height="19" rx="1.8" /><rect x="3.9" y="-6.5" width="3.6" height="13" rx="1.8" /></g>
      <rect x="8" y="8" width="36" height="36" rx="10" fill="none" style={{ stroke: "rgb(var(--c-brand))" }} strokeWidth="6" />
      <rect x="20" y="20" width="36" height="36" rx="10" fill="none" style={{ stroke: "rgb(var(--c-ink))" }} strokeWidth="6" />
      <path d="M14 44H26" fill="none" style={{ stroke: "rgb(var(--c-brand))" }} strokeWidth="6" />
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
