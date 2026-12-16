import { MODE_ORDER } from './modes';
import { schoolDay } from './today';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The student's Today page from their own saved attempts (newest first): the latest attempt, the latest of each
 * practice mode, and the last 7 days in numbers.
 */
export function studentToday(attempts = [], now = new Date()) {
  const latest = attempts[0] || null;
  const perMode = MODE_ORDER.map((mode) => ({ mode, last: attempts.find((a) => a.mode === mode) || null }));

  const since = now.getTime() - WEEK_MS;
  const week = attempts.filter((a) => new Date(a.created_at).getTime() >= since);
  const seconds = week.reduce((sum, a) => sum + (a.duration_seconds || 0), 0);
  const days = new Set(week.map((a) => schoolDay(a.created_at))).size;

  return {
    latest,
    perMode,
    week: { attempts: week.length, minutes: Math.round(seconds / 60), days },
  };
}

/** A saved score as the student reads it: "86%" for Read Aloud, "76 speaker score" for Mattering, else "72/100". */
export function scoreText(mode, score) {
  if (score === null || score === undefined) return '';
  const n = Math.round(score);
  if (mode === 'read_aloud') return `${n}%`;
  if (mode === 'mattering') return `${n} speaker score`;
  return `${n}/100`;
}
