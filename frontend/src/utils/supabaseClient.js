import { createBrowserClient } from '@supabase/ssr'

/**
 * HreFSpeak signs in with the shared HreF login (href-school), like the Portal, HreFTrack, HreFCode and HreFAstro.
 * The session lives in a cookie: in production VITE_COOKIE_DOMAIN is ".href.institute", so a login at the Portal
 * (or in any HreF app) also works here, and signing in here works there. Locally it stays empty and the cookie
 * stays on localhost. HreFSpeak's tables are in their own schema (VITE_SUPABASE_SCHEMA, "speak").
 */
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
const wantedDomain = (import.meta.env.VITE_COOKIE_DOMAIN || '').trim()
// Only when this page is on that domain (speak.href.institute): on a preview URL the browser would refuse the
// cookie and nobody could log in, so there the session stays on the preview's own host.
const host = typeof window !== 'undefined' ? window.location.hostname : ''
const cookieDomain = wantedDomain && (host === wantedDomain.replace(/^\./, '') || host.endsWith(wantedDomain.startsWith('.') ? wantedDomain : `.${wantedDomain}`))
  ? wantedDomain : ''
const schema = (import.meta.env.VITE_SUPABASE_SCHEMA || 'speak').trim()

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('Supabase credentials missing. Ensure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set in your environment.')
}

export const DB_SCHEMA = schema

export const supabase = createBrowserClient(supabaseUrl, supabaseAnonKey, {
  db: { schema },
  cookieOptions: cookieDomain
    ? { domain: cookieDomain, path: '/', sameSite: 'lax', secure: true }
    : { path: '/', sameSite: 'lax' },
})

// One login for every role now. The old names stay so the screens keep their imports.
export const supabaseStudent = supabase
export const supabaseTeacher = supabase
export const supabaseAdmin = supabase
export const supabaseScorer = supabase
