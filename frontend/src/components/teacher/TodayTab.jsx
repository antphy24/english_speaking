import { ArrowRight, CircleCheck } from 'lucide-react';
import { Button } from '../UI/Button';
import { modeLabel } from '../../utils/modes';
import { whenLabel } from '../../utils/today';

function duration(totalSeconds) {
  const minutes = Math.round((totalSeconds || 0) / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function Section({ title, action, children }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-5 md:p-6 shadow-card">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-[1.05rem] font-semibold text-ink">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/**
 * The teacher's Today page: what needs them, how many practised today, the latest attempts. Built from the data the
 * dashboard has already loaded (see utils/teacherToday.js), so it adds no request.
 */
export function TodayTab({ today, classesList, allAssessments, formatScoreDetails, onOpen, onReview }) {
  const { flagged, quiet, unlinked, perClass, secondsToday, todayAttempts } = today;

  const needs = [
    flagged.length > 0 && {
      key: 'flagged',
      text: `${plural(flagged.length, 'attempt', 'attempts')} from the last 7 days ${flagged.length === 1 ? 'has' : 'have'} an integrity flag.`,
      action: 'Review',
      to: 'scores',
      primary: true,
    },
    quiet.length > 0 && {
      key: 'quiet',
      text: `${plural(quiet.length, "student hasn't", "students haven't")} practised for 7 days.`,
      action: 'See who',
      to: 'activity',
    },
    unlinked.length > 0 && {
      key: 'unlinked',
      text: `${plural(unlinked.length, 'class is', 'classes are')} not linked to a school class.`,
      action: 'Link',
      to: 'classes',
    },
  ].filter(Boolean);

  if (classesList.length === 0) {
    return (
      <Section title="Start here">
        <p className="text-sm text-ink-muted">You have no classes yet. Make one, and your students can start practising.</p>
        <div className="mt-4">
          <Button onClick={() => onOpen('classes')}>Make a class</Button>
        </div>
      </Section>
    );
  }

  const latest = allAssessments.slice(0, 8);

  return (
    <div className="grid gap-5 md:gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <Section title="Needs you">
        {needs.length === 0 ? (
          <p className="flex items-center gap-2 py-2 text-sm text-ink-muted">
            <CircleCheck className="w-[18px] h-[18px] text-success" aria-hidden="true" />
            Nothing needs you right now.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {needs.map((n) => (
              <li key={n.key} className="flex items-center gap-4 py-3 first:pt-1 last:pb-0">
                <p className="min-w-0 flex-1 text-sm text-ink">{n.text}</p>
                <Button size="sm" variant={n.primary ? 'primary' : 'secondary'} onClick={() => onOpen(n.to)}>
                  {n.action}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Practised today">
        <ul className="space-y-3">
          {perClass.map((c) => {
            const pct = c.total ? Math.round((c.practised / c.total) * 100) : 0;
            return (
              <li key={c.id}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate font-medium text-ink">{c.name}</span>
                  <span className="shrink-0 tabular-nums text-ink-muted">{c.practised} of {c.total}</span>
                </div>
                <div
                  role="progressbar"
                  aria-label={`${c.name}: students who practised today`}
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-muted"
                >
                  <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mt-4 text-sm text-ink-muted">
          {todayAttempts.length === 0
            ? 'No attempts yet today.'
            : `${plural(todayAttempts.length, 'attempt', 'attempts')} and ${duration(secondsToday)} of practice since midnight.`}
        </p>
      </Section>

      <div className="xl:col-span-2">
        <Section
          title="Latest attempts"
          action={
            <button type="button" onClick={() => onOpen('scores')} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-ink hover:underline">
              All results <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          }
        >
          {latest.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-subtle">No attempts yet.</p>
          ) : (
            <div className="-mx-5 overflow-x-auto md:-mx-6">
              <table className="w-full text-left text-sm">
                <thead className="text-[13px] text-ink-muted">
                  <tr>
                    <th className="px-5 py-2 font-medium md:pl-6">Time</th>
                    <th className="px-3 py-2 font-medium">Student</th>
                    <th className="px-3 py-2 font-medium">Class</th>
                    <th className="px-3 py-2 font-medium">Mode</th>
                    <th className="px-5 py-2 font-medium md:pr-6">Score</th>
                  </tr>
                </thead>
                <tbody>
                  {latest.map((a) => (
                    <tr
                      key={a.id}
                      onClick={() => onReview?.(a)}
                      className="cursor-pointer border-t border-line transition-colors hover:bg-surface-muted"
                    >
                      <td className="px-5 py-2.5 tabular-nums text-ink-muted whitespace-nowrap md:pl-6">{whenLabel(a.created_at)}</td>
                      <td className="px-3 py-2.5 font-medium text-ink">
                        <button type="button" onClick={(e) => { e.stopPropagation(); onReview?.(a); }} className="text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded">
                          {a.student?.full_name || 'Student'}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-ink-muted whitespace-nowrap">{a.student?.class?.class_name || '-'}</td>
                      <td className="px-3 py-2.5 text-ink-muted whitespace-nowrap">{modeLabel(a.mode)}</td>
                      <td className="px-5 py-2.5 md:pr-6">{formatScoreDetails(a.mode, a.feedback)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}

export default TodayTab;
