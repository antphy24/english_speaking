import { integrityLabel } from '../components/UI/ScoreCard';
import { schoolDay } from './today';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** What the teacher's Today page and the sidebar counts are built from; all from the data the dashboard already loads. */
export function teacherToday({ classesList = [], allStudents = [], allAssessments = [], activityData = [], schoolClasses = [] }) {
  const now = Date.now();
  const today = schoolDay();
  const lastWeek = (row) => now - new Date(row.created_at).getTime() <= WEEK_MS;

  // Attempts from the last 7 days with an integrity flag (possible AI answer, left the app, tried to copy).
  const flagged = allAssessments.filter((a) => lastWeek(a) && integrityLabel(a.feedback?.integrity));

  // Students with no attempt in the last 7 days.
  const recent = new Set(allAssessments.filter(lastWeek).map((a) => a.student_id));
  const quiet = allStudents.filter((s) => !recent.has(s.id));

  // Classes not linked to a school class (only worth asking when the school list has classes to link to).
  const unlinked = schoolClasses.length > 0 ? classesList.filter((c) => !c.school_class_id) : [];

  // Practised today, per class: students with at least one attempt since midnight WITA.
  const todayAttempts = allAssessments.filter((a) => schoolDay(a.created_at) === today);
  const practisedToday = new Set(todayAttempts.map((a) => a.student_id));
  const perClass = classesList.map((c) => {
    const students = allStudents.filter((s) => s.class_id === c.id);
    return {
      id: c.id,
      name: c.class_name,
      total: students.length,
      practised: students.filter((s) => practisedToday.has(s.id)).length,
    };
  });

  const secondsToday = activityData
    .filter((log) => schoolDay(log.created_at) === today)
    .reduce((sum, log) => sum + (log.active_seconds || 0), 0);

  return { flagged, quiet, unlinked, todayAttempts, perClass, secondsToday };
}
