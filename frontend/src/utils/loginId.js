/**
 * Shared HreF login: students type their NIS, staff their NIK. The login email behind it is
 * <login_id>@id.href.institute, where login_id is the ID in lower case, letters and digits only, without leading
 * zeros for numbers (04.0985.2025 -> 409852025). Same rule as src/lib/login-id.ts in the other HreF apps.
 */
export const LOGIN_DOMAIN = import.meta.env.VITE_LOGIN_DOMAIN || 'id.href.institute';

/** The HreF Portal: the app cards, and where a forgotten password is sorted out. */
export const PORTAL_URL = import.meta.env.VITE_PORTAL_URL || 'https://href.institute';

export function loginIdOf(raw) {
  const t = String(raw ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, '') : t;
}

/** A typed email is used as it is (research scorers); an ID becomes its login email. */
export function loginEmailOf(raw) {
  const typed = String(raw ?? '').trim();
  if (typed.includes('@')) return typed.toLowerCase();
  const id = loginIdOf(typed);
  return id ? `${id}@${LOGIN_DOMAIN}` : null;
}
