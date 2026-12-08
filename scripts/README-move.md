# Moving HreFSpeak to href-school (the shared HreF login)

HreFSpeak leaves its own Supabase project and joins href-school, like HreFAstro did on 2 December 2026:
its tables go into the schema `speak`, students sign in with their NIS and teachers with their NIK (the same
password as in the other HreF apps), and access is `core.app_access` with app `speak`
(roles `student`, `teacher`, `admin`). The old project is only read and stays as the fallback.

Plan: https://claude.ai/artifact/WhgTrNEVnu884NzGRAvKWF

## 0. Once: settings for the script

```bash
cd english_speaking
python3 -m venv .move-venv && . .move-venv/bin/activate
pip install "psycopg[binary]" httpx
cat > scripts/.env.move <<'EOF'
# Supabase dashboard > Connect > Session pooler (copy the URI, put in the database password)
OLD_DATABASE_URL=postgresql://postgres.OLDREF:PASSWORD@aws-0-REGION.pooler.supabase.com:5432/postgres
NEW_DATABASE_URL=postgresql://postgres.HREFSCHOOLREF:PASSWORD@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres
# Project Settings > API
OLD_SUPABASE_URL=https://OLDREF.supabase.co
OLD_SERVICE_ROLE_KEY=...
NEW_SUPABASE_URL=https://HREFSCHOOLREF.supabase.co
NEW_SERVICE_ROLE_KEY=...
EOF
```

`scripts/.env.move`, `scripts/teachers.csv` and `scripts/move-report.csv` hold keys and names: they are in
`.gitignore` and never go into git.

## 1. Dry run (changes nothing; repeat until it says "Nothing blocks the copy")

```bash
python scripts/move_to_href_school.py check
```

- The first run writes `scripts/teachers.csv`. Put each approved teacher's NIK in the `nik` column.
- `scripts/move-report.csv` lists students whose NIS is not on the school list, people marked "left school",
  and teachers without a NIK. Fix the NIS in HreFSpeak or the person on the school list, then check again.
  Students who really are new to HreF can be added during the copy with `--add-new-people`.
- A student whose NIS was typed wrongly in HreFSpeak (or a nickname / made-up NIS) is fixed with
  `scripts/nis-fixes.csv` (columns `login,correct_id`: the old HreFSpeak login email and the real ID as written on
  the school list). The copy links that row to the right person and corrects its NIS.

## 2. Switch-over evening

1. Tell teachers HreFSpeak is closed for about an hour (no practice is saved during the copy).
2. Copy:
   ```bash
   python scripts/move_to_href_school.py copy            # add --add-new-people if the check said so
   ```
   Recordings are copied at the end; if that is interrupted, run `python scripts/move_to_href_school.py files`
   (it only copies what is missing). `--replace` starts over from an empty `speak` schema: never use it after
   people have practised on the new setup, because it drops what they saved.
3. href-school dashboard > Project Settings > Data API > Exposed schemas: add `speak`, save.
4. Backend (Hugging Face Space > Settings > Variables and secrets):
   - `SUPABASE_URL` = href-school URL, `SUPABASE_SERVICE_ROLE_KEY` = href-school service role key
   - `SUPABASE_DB_SCHEMA` = `speak`
   - `RECORDINGS_BUCKET` = `speak-recordings`, `RESEARCH_BUCKET` = `speak-research`
   - `ALLOWED_ORIGINS` keeps the HreFSpeak site address

   Then put the new backend code on the Space (it does not follow GitHub by itself):
   ```bash
   git checkout main && git pull
   pip install -U huggingface_hub && hf auth login      # token with write access
   hf upload USER/SPACE backend . --repo-type=space \
     --exclude "__pycache__/*" --exclude "*/__pycache__/*" --exclude ".env*" \
     --exclude "service_account*.json" --exclude "*.webm" --exclude "=*" \
     --exclude "*venv*/*" --exclude "test_env/*"
   ```
   The Space rebuilds; wait for "Running".
5. Vercel (HreFSpeak project > Settings > Environment Variables, Production):
   - `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` = href-school values
   - `VITE_SUPABASE_SCHEMA` = `speak`
   - `VITE_COOKIE_DOMAIN` = `.href.institute` (shares the login with the Portal; only works when HreFSpeak is
     served at `speak.href.institute`)
   - `VITE_PORTAL_URL` = `https://href.institute`
   Merge the pull request (or redeploy) so the new settings are built in.
6. Check: one student (NIS), one teacher (NIK), one admin (Teachers page), one research scorer, a practice
   attempt that gets scored, and an old recording that still plays.
7. Research scorers: their logins were made again with new passwords. In Research tests > the study > Scorers,
   set each one a password and pass it on.

## 3. Fallback (about two weeks)

The old project is untouched. If something is wrong: put the old values back in the Space and Vercel settings
(remove `SUPABASE_DB_SCHEMA` and `VITE_COOKIE_DOMAIN`), restart the Space and promote the previous Vercel
deployment. Practice saved on href-school in between stays there. After two quiet weeks, pause the old project.
