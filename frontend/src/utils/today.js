// The school's day runs on WITA (Asia/Makassar), like every HreF app's Today page.
export const SCHOOL_TIMEZONE = 'Asia/Makassar';

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: SCHOOL_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const headerFormat = new Intl.DateTimeFormat('en-GB', { timeZone: SCHOOL_TIMEZONE, weekday: 'long', day: 'numeric', month: 'long' });
const timeFormat = new Intl.DateTimeFormat('en-GB', { timeZone: SCHOOL_TIMEZONE, hour: '2-digit', minute: '2-digit' });
const shortDayFormat = new Intl.DateTimeFormat('en-GB', { timeZone: SCHOOL_TIMEZONE, day: 'numeric', month: 'short' });

/** "2026-12-15" for the school's calendar day of a date. */
export const schoolDay = (date = new Date()) => dayFormat.format(new Date(date));

/** "Tuesday 15 December": the line under every Today header. */
export const todayLabel = (date = new Date()) => headerFormat.format(date).replace(',', '');

/** "14:05" today, "12 Dec" on another day. */
export function whenLabel(date) {
  const d = new Date(date);
  return schoolDay(d) === schoolDay() ? timeFormat.format(d) : shortDayFormat.format(d);
}
