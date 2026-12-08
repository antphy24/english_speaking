import { supabase } from './supabaseClient';

/**
 * The signed-in person on the shared HreF login.
 * A student has one student row per class; the class they picked is remembered on this device and sent to the
 * backend as X-Speak-Student, so scores land in that class.
 */
const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';
const CLASS_KEY = 'hs-student-id';

export function chosenStudentId() {
  try { return localStorage.getItem(CLASS_KEY) || null; } catch { return null; }
}

export function chooseStudent(id) {
  try {
    if (id) localStorage.setItem(CLASS_KEY, id); else localStorage.removeItem(CLASS_KEY);
  } catch { /* private mode */ }
}

/** Headers that tell the backend which class a student is working in. */
export function studentHeaders() {
  const id = chosenStudentId();
  return id ? { 'X-Speak-Student': id } : {};
}

async function authed(path, options = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { status: 401, body: null };
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { ...(options.headers || {}), Authorization: `Bearer ${session.access_token}`,
               ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  let body = null;
  try { body = await res.json(); } catch { /* empty */ }
  return { status: res.status, body };
}

/**
 * Who is signed in: { role: 'student' | 'teacher' | 'admin' | 'scorer' | null, name, mustChangePassword }.
 * null when nobody is signed in. Throws when the server cannot be reached.
 */
export async function whoAmI() {
  const { status, body } = await authed('/me');
  if (status === 401) return null;
  if (status !== 200 || !body) throw new Error(body?.detail || 'Could not check your account. Please try again.');
  return body;
}

/** Sets a new shared HreF password (every HreF app) and clears the "change your first password" mark. */
export async function changeMyPassword(password) {
  const { data: { session } } = await supabase.auth.getSession();
  const email = session?.user?.email;
  const { status, body } = await authed('/me/password', { method: 'POST', body: JSON.stringify({ password }) });
  if (status !== 200) throw new Error(body?.detail || 'Could not change the password. Please try again.');
  // Changing the password ends the login's sessions on the server, so the current one can no longer be refreshed
  // or checked. Log in again with the new password to get a fresh session (and the cleared "change" mark).
  const { error } = email
    ? await supabase.auth.signInWithPassword({ email, password })
    : await supabase.auth.refreshSession();
  if (error) throw new Error('Your new password is saved. Please log in again with it.');
}

/**
 * The signed-in student's current class row (with its class), and all their classes.
 * Returns { student: null, all: [] } for a login that is in no HreFSpeak class.
 */
export async function loadMyStudent() {
  const { data, error } = await supabase
    .rpc('my_students')
    .select('*, class:classes(class_name, class_code, grade_level)');
  if (error) throw error;
  const all = data || [];
  const wanted = chosenStudentId();
  const student = all.find((s) => s.id === wanted) || all[0] || null;
  chooseStudent(student?.id || null);
  return { student, all };
}

export async function signOut() {
  chooseStudent(null);
  await supabase.auth.signOut();
}
