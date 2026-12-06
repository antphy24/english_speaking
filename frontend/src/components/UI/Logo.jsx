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

// "HreF" and "Speak" outlined from Geist 650 (href-institute brand/source/wordmark-paths.json), so the name looks the
// same as in every other HreF app while the interface keeps Plus Jakarta Sans.
const WORDMARK_HREF = "M7.7 -71H21.8V-37.2L15.45 -41.75H56.55L50.2 -37.2V-71H64.3V0H50.2V-34.2L56.55 -29.7H15.45L21.8 -34.2V0H7.7Z M75.5 -53.5H88.6L89.1 -38.3L88 -38.55Q89.25 -46.4 92.55 -49.95Q95.85 -53.5 101.7 -53.5H106.6V-41.8H101.65Q97.4 -41.8 94.73 -40.62Q92.05 -39.45 90.73 -36.95Q89.4 -34.45 89.4 -30.45V0H75.5Z M109.1 -26.75Q109.1 -35.1 112.38 -41.45Q115.65 -47.8 121.62 -51.25Q127.6 -54.7 135.5 -54.7Q143.25 -54.7 149.1 -51.25Q154.95 -47.8 158.12 -41.28Q161.3 -34.75 161.3 -25.9V-22.95H123.5Q123.75 -16.4 127.03 -13Q130.3 -9.6 135.9 -9.6Q139.95 -9.6 142.62 -11.35Q145.3 -13.1 146.45 -16.55L160.55 -15.7Q158.4 -7.8 151.78 -3.3Q145.15 1.2 135.7 1.2Q127.7 1.2 121.68 -2.25Q115.65 -5.7 112.38 -12.03Q109.1 -18.35 109.1 -26.75ZM135.5 -44.1Q130.5 -44.1 127.33 -40.9Q124.15 -37.7 123.5 -31.85H147Q146.65 -37.85 143.6 -40.98Q140.55 -44.1 135.5 -44.1Z M171 -71H219.25V-58.95H177.35L185.1 -66.95V-34.4L177.35 -40.65H217.45V-28.75H177.35L185.1 -35V0H171Z";
const WORDMARK_SPEAK = "M226.7 -23.25 240.95 -24Q241.55 -19.55 243.5 -16.5Q245.45 -13.45 248.75 -11.88Q252.05 -10.3 256.8 -10.3Q262.85 -10.3 266.1 -12.53Q269.35 -14.75 269.35 -19Q269.35 -21.75 268.05 -23.7Q266.75 -25.65 263.18 -27.28Q259.6 -28.9 252.8 -30.5Q243.55 -32.6 238.28 -35.17Q233 -37.75 230.55 -41.6Q228.1 -45.45 228.1 -51.4Q228.1 -57.65 231.22 -62.45Q234.35 -67.25 240.25 -69.93Q246.15 -72.6 254.2 -72.6Q262.6 -72.6 268.68 -69.58Q274.75 -66.55 278.2 -61.2Q281.65 -55.85 282.45 -48.8L268.3 -48.1Q267.9 -51.9 266.1 -54.75Q264.3 -57.6 261.25 -59.15Q258.2 -60.7 254 -60.7Q248.65 -60.7 245.53 -58.28Q242.4 -55.85 242.4 -51.9Q242.4 -49.1 243.75 -47.3Q245.1 -45.5 248.32 -44.17Q251.55 -42.85 257.8 -41.5Q267.35 -39.5 273.02 -36.48Q278.7 -33.45 281.17 -29.35Q283.65 -25.25 283.65 -19.7Q283.65 -13.2 280.32 -8.4Q277 -3.6 270.88 -1Q264.75 1.6 256.6 1.6Q247.7 1.6 241.18 -1.47Q234.65 -4.55 230.95 -10.15Q227.25 -15.75 226.7 -23.25Z M292.1 -53.5H305.45L305.75 -42.15L304.5 -42.7Q306.4 -48.45 310.96 -51.58Q315.52 -54.7 321.6 -54.7Q328.9 -54.7 334.03 -51.05Q339.15 -47.4 341.7 -41.05Q344.25 -34.7 344.25 -26.75Q344.25 -18.8 341.68 -12.45Q339.1 -6.1 333.98 -2.45Q328.85 1.2 321.51 1.2Q317.55 1.2 314.13 -0.22Q310.7 -1.65 308.25 -4.28Q305.8 -6.9 304.75 -10.4L306 -11.3V15H292.1ZM329.9 -26.75Q329.9 -34.7 326.69 -39.23Q323.48 -43.75 317.94 -43.75Q314.25 -43.75 311.55 -41.81Q308.86 -39.88 307.43 -36.09Q306 -32.3 306 -26.76Q306 -21.22 307.43 -17.41Q308.85 -13.6 311.5 -11.68Q314.15 -9.75 317.94 -9.75Q323.5 -9.75 326.7 -14.28Q329.9 -18.8 329.9 -26.75Z M349.6 -26.75Q349.6 -35.1 352.88 -41.45Q356.15 -47.8 362.12 -51.25Q368.1 -54.7 376 -54.7Q383.75 -54.7 389.6 -51.25Q395.45 -47.8 398.62 -41.28Q401.8 -34.75 401.8 -25.9V-22.95H364Q364.25 -16.4 367.52 -13Q370.8 -9.6 376.4 -9.6Q380.45 -9.6 383.12 -11.35Q385.8 -13.1 386.95 -16.55L401.05 -15.7Q398.9 -7.8 392.28 -3.3Q385.65 1.2 376.2 1.2Q368.2 1.2 362.18 -2.25Q356.15 -5.7 352.88 -12.03Q349.6 -18.35 349.6 -26.75ZM376 -44.1Q371 -44.1 367.83 -40.9Q364.65 -37.7 364 -31.85H387.5Q387.15 -37.85 384.1 -40.98Q381.05 -44.1 376 -44.1Z M407.3 -13.4Q407.3 -20.3 411.58 -24.2Q415.85 -28.1 424.8 -29.9L442.3 -33.35Q442.3 -38.8 439.83 -41.55Q437.35 -44.3 432.6 -44.3Q428.2 -44.3 425.65 -42.28Q423.1 -40.25 422.25 -36.3L408.2 -36.95Q409.7 -45.6 416.02 -50.15Q422.35 -54.7 432.6 -54.7Q444.25 -54.7 450.23 -49Q456.2 -43.3 456.2 -32.4V-13.55Q456.2 -11.4 456.93 -10.6Q457.65 -9.8 459.2 -9.8H460.8V0Q460.05 0.2 458.62 0.35Q457.2 0.5 455.8 0.5Q450.3 0.5 447.2 -2.25Q444.1 -5 444.1 -11.7L445.3 -10.8Q443.95 -5.4 438.78 -2.1Q433.6 1.2 426 1.2Q417.5 1.2 412.4 -2.68Q407.3 -6.55 407.3 -13.4ZM442.3 -21.5V-24.3L429.3 -21.6Q425.35 -20.85 423.5 -19.12Q421.65 -17.4 421.65 -14.7Q421.65 -11.75 423.55 -10.18Q425.45 -8.6 429.1 -8.6Q433.1 -8.6 436.08 -10.18Q439.05 -11.75 440.68 -14.68Q442.3 -17.6 442.3 -21.5Z M468.3 -71H482.2V-30.45L503.1 -53.5H520L499.15 -31.35L520.65 0H505.25L490.1 -23.3L482.2 -14.9V0H468.3Z";

/** "HreFSpeak": "HreF" in the text colour and "Speak" in the logo orange (a lighter step in dark mode). Sized by font-size. */
export function Wordmark({ className = '' }) {
  return (
    <span className={`inline-flex items-center ${className}`}>
      <svg viewBox="0 -73 526 89" aria-hidden="true" style={{ height: '0.88em', width: 'auto' }} className="block shrink-0 overflow-visible">
        <path d={WORDMARK_HREF} style={{ fill: 'rgb(var(--c-ink))' }} />
        <path d={WORDMARK_SPEAK} style={{ fill: 'rgb(var(--c-wordmark-app))' }} />
      </svg>
      <span className="sr-only">HreFSpeak</span>
    </span>
  );
}

export function Logo({ size = 'md', markOnly = false, className = '' }) {
  const s = SIZES[size] || SIZES.md;
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <Mark className={s.mark} />
      {markOnly ? (
        <span className="sr-only">HreFSpeak</span>
      ) : (
        <Wordmark className={s.text} />
      )}
    </span>
  );
}

export default Logo;

/** The HreF Institute mark: outline square and solid square in the current text colour. */
export function InstituteMark({ className = '' }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={`shrink-0 ${className}`}>
      <rect x="12" y="12" width="30" height="30" rx="8" fill="none" stroke="currentColor" strokeWidth="5.5" />
      <rect x="24" y="24" width="30" height="30" rx="8" fill="currentColor" />
    </svg>
  );
}

/** One quiet line with the small Institute mark and the institution's name (HreF family Institute line). */
export function InstituteLine({ className = '' }) {
  return (
    <p className={`flex items-center gap-1.5 text-xs text-ink-subtle ${className}`}>
      <InstituteMark className="w-3.5 h-3.5" />
      HreF Institute
    </p>
  );
}
