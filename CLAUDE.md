@AGENTS.md

# english_speaking: HreFSpeak (speak.href.institute)

HreFSpeak is the English speaking practice and AI assessment app of the HreF apps: Read Aloud, IELTS Q&A, AI
Conversation, Debate and Mattering modes, teacher and admin dashboards with Excel export, and a research
speaking test scored by separate research scorers. It is on the shared Supabase project href-school and shares
the HreF login. The rules in `AGENTS.md` (above) come first: they keep you off `main`, away from secrets and
student data, and out of backend/auth/AI changes during design work.

This repository is **public**: keep secrets, env values, student data and internal-only notes out of every file
here, this one included.

**Ecosystem:** how all HreF apps share login and data, and the decisions already made, are in the Portal repo
`antphy24/href-institute` (private), files `docs/ECOSYSTEM.md` and `docs/DECISIONS.md`. Read them before
changing login, access or anything shared.

## Layout and stack

- `frontend/`: React 18, Vite 8, Tailwind 3, React Router 7, `@supabase/ssr` (cookie session). Deployed on
  Vercel from `frontend/` (`frontend/vercel.json` rewrites every path to `index.html`).
- `backend/`: Python FastAPI (`main.py`, `research_api.py`) with RQ workers (`worker.py`) and a Redis server in
  the same container, run by `supervisord.conf` (`start.sh`). Docker image (`Dockerfile`, Python 3.12, a local
  Whisper model as fallback) deployed as a Hugging Face Space on port 7860 (`backend/README.md`). How the Space
  receives new code is not in this repo.
- AI: Groq (Whisper transcription, chat and grading models, rate-limited queue in `utils/ratelimit.py` and
  `utils/ai.py`) and Gemini. Submission flow: `backend/README.md`.
- `supabase/migrations/`: SQL of the old (pre-href-school) project. `supabase/href-school/`: the SQL for schema
  `speak` on href-school (`speak_rules.sql` holds every row rule and is the whole truth for them;
  `speak_school_classes.sql` links a Speak class to a Portal school class).
- `scripts/move_to_href_school.py` and `scripts/README-move.md`: the one-time move to href-school (done).

## Run

```bash
cd frontend && npm install && npm run dev      # http://localhost:5173
npm run build && npm run lint                  # from frontend/
python -m venv venv && pip install -r backend/requirements.txt && python backend/main.py   # :8000
```

The many `test_*.py` and `*-test.js` files are one-off scripts, not a test suite.

Env (names only, never commit values). Frontend: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`,
`VITE_SUPABASE_SCHEMA` (default `speak`), `VITE_COOKIE_DOMAIN` (`.href.institute` in production),
`VITE_LOGIN_DOMAIN`, `VITE_API_BASE`, `VITE_PORTAL_URL`. Backend: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
`SUPABASE_DB_SCHEMA` (`speak`; unset or `public` = the old project), `LOGIN_DOMAIN`, `GROQ_API_KEY`,
`GEMINI_API_KEY`, `REDIS_URL`, `ALLOWED_ORIGINS`, plus tuning variables (`GROQ_LIMIT*`, `LOCAL_ASR_*`,
`LOCAL_WHISPER_*`, `RESEARCH_*`, `RECORDINGS_*`, `KEEP_RECORDINGS`).

## Login and access

- No sign-in form except `/scorer/login`: everyone logs in at the Portal. `frontend/src/components/SignIn.jsx`
  sits behind `/login`, `/student/login`, `/teacher/login` and `/admin/login` (`/` goes to `/student/login`); signed
  out, it sends people to `https://href.institute/login?next=<page>` (`frontend/src/utils/portal.js`), signed in it
  routes by role. A signed-out student opening a speaking test comes back to it after login. NIS or NIK →
  `<login_id>@id.href.institute` (`utils/loginId.js`). The session cookie uses `VITE_COOKIE_DOMAIN`
  (`utils/supabaseClient.js`).
- First or reset passwords are changed at the Portal's `/change-password?next=<page>`.
- Roles: `core.app_access` with app `speak`: `student`, `teacher`, `admin` (and `learner` for staff). The backend
  finds the person in `core.people` and the role with `Accept-Profile: core` (`backend/utils/supa.py`). A
  student has one `speak.students` row per class; the chosen class is sent as `X-Speak-Student`.
- Research scorers are separate on purpose (decision of 12 Dec 2026): `/scorer/login`, their own logins outside
  the school list, `app_metadata.kind = "scorer"`.
- `SHARED_LOGIN` (backend, true when `SUPABASE_DB_SCHEMA` is not `public`) turns off the old per-app account
  paths: passwords are reset in the Portal, not here.
- Logout (`utils/me.js` `signOut`) signs out this browser only (`scope: 'local'`, like the other apps), then the
  Portal's login. Scorers sign out of their own client (`supabaseScorer`) separately.

## Rules

- Follow `AGENTS.md` and `DESIGN.md` here. The brand is orange (`#d9541e`, `#c2461a` for buttons) as `DESIGN.md`
  and the Portal's `apps.ts` say; the "royal-blue" in `AGENTS.md` is out of date.
- Do not change scoring, AI prompts or model providers as a side effect of other work.
- Row rules for `speak` live only in `supabase/href-school/speak_rules.sql`; change them there and re-run it.
- Work on a feature branch and open a pull request; never push to `main`; the owner merges.

## Known gaps

- The root `README.md` still describes the old setup (Google Sheets leaderboard, a service-account file, Windows
  paths); the app now stores everything on href-school.
- `supabase/migrations/` is for the old project only; new SQL goes in `supabase/href-school/`.
- `AGENTS.md` still calls the brand royal blue; `DESIGN.md` and the code use orange.
