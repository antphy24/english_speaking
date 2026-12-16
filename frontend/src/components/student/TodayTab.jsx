import { useEffect, useState } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { supabase } from '../../utils/supabaseClient';
import { Button } from '../UI/Button';
import Spinner from '../UI/Spinner';
import { modeLabel } from '../../utils/modes';
import { whenLabel } from '../../utils/today';
import { studentToday, scoreText } from '../../utils/studentToday';

function Section({ title, children }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-5 md:p-6 shadow-card">
      <h2 className="mb-3 text-[1.05rem] font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

function Tile({ value, label }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3.5">
      <div className="text-2xl font-semibold text-ink tabular-nums">{value}</div>
      <div className="mt-0.5 text-sm text-ink-muted">{label}</div>
    </div>
  );
}

/**
 * The student's Today page: where they left off, each practice mode with its last score, and their week. Reads only
 * the student's own saved attempts, the same rows the Leaderboard's "My scores" shows.
 */
export function TodayTab({ student, modeIcons, modeBlurbs, onOpen }) {
  const [attempts, setAttempts] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!student?.id) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase
          .from('assessments')
          .select('id, mode, score, created_at, duration_seconds')
          .eq('student_id', student.id)
          .order('created_at', { ascending: false })
          .limit(500);
        if (error) throw error;
        if (!cancelled) setAttempts(data || []);
      } catch (err) {
        console.error('Could not load your attempts:', err);
        if (!cancelled) {
          setFailed(true);
          setAttempts([]);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [student?.id]);

  if (attempts === null) {
    return (
      <div className="flex justify-center py-12">
        <Spinner message="Loading your practice..." />
      </div>
    );
  }

  const { latest, perMode, week } = studentToday(attempts);

  return (
    <div className="flex flex-col gap-5 md:gap-6">
      {failed && (
        <p role="alert" className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink-muted">
          Could not load your scores. Check your connection and open Today again.
        </p>
      )}

      <Section title={latest ? 'Pick up where you left off' : 'Start here'}>
        {latest ? (
          <div className="flex flex-wrap items-center gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold text-ink">{modeLabel(latest.mode)}</p>
              <p className="text-sm text-ink-muted tabular-nums">
                {whenLabel(latest.created_at)} · {scoreText(latest.mode, latest.score)}
              </p>
            </div>
            <Button icon={RotateCcw} onClick={() => onOpen(latest.mode)}>Try again</Button>
          </div>
        ) : (
          <p className="text-sm text-ink-muted">You have no saved attempts yet. Pick a practice mode below to start.</p>
        )}
      </Section>

      <section aria-labelledby="practice-heading">
        <h2 id="practice-heading" className="mb-3 text-[1.05rem] font-semibold text-ink">Practice</h2>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {perMode.map(({ mode, last }) => {
            const Icon = modeIcons[mode];
            return (
              <li key={mode}>
                <button
                  type="button"
                  onClick={() => onOpen(mode)}
                  className="group flex h-full w-full items-start gap-3.5 rounded-xl border border-line bg-surface p-4 text-left shadow-card transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {Icon && (
                    <span aria-hidden="true" className="flex w-10 h-10 shrink-0 items-center justify-center rounded-[10px] bg-surface-muted text-ink">
                      <Icon className="w-5 h-5" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-[15px] font-semibold text-ink">
                      {modeLabel(mode)}
                      <ArrowRight className="w-4 h-4 text-ink-subtle transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                    <span className="mt-0.5 block text-sm text-ink-muted">{modeBlurbs[mode]}</span>
                    <span className="mt-2 block text-xs text-ink-subtle tabular-nums">
                      {last ? `Last: ${scoreText(mode, last.score)}, ${whenLabel(last.created_at)}` : 'Not tried yet'}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="week-heading">
        <h2 id="week-heading" className="mb-3 text-[1.05rem] font-semibold text-ink">Last 7 days</h2>
        <div className="grid gap-3 grid-cols-3">
          <Tile value={week.attempts} label={week.attempts === 1 ? 'attempt' : 'attempts'} />
          <Tile value={week.minutes} label="minutes speaking" />
          <Tile value={week.days} label={week.days === 1 ? 'day practised' : 'days practised'} />
        </div>
      </section>
    </div>
  );
}

export default TodayTab;
