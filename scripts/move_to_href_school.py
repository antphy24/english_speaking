#!/usr/bin/env python3
"""
Moves HreFSpeak from its own Supabase project to href-school, the project shared by every HreF app.

    python scripts/move_to_href_school.py check     # reads both projects, changes nothing, writes a report
    python scripts/move_to_href_school.py copy      # makes schema `speak` on href-school and copies everything
    python scripts/move_to_href_school.py files     # copies only the recordings again (safe to repeat)

What `copy` does, in order:
  1. makes every HreFSpeak table in the schema `speak` on href-school, with the same columns, keys and indexes
  2. copies every row (ids stay the same, so every score, log and recording keeps pointing at its student)
  3. links each student row to the school list (core.people) by NIS, and each teacher to their NIK
     (teachers.csv); a person on the list without a login gets one, first password = their ID padded to 6
  4. gives HreFSpeak access in core.app_access (app 'speak': student / teacher / admin)
  5. makes the research scorers' logins again (same ids; the teacher sets new passwords in the Research tab)
  6. copies the recordings into the buckets speak-recordings and speak-research
  7. runs supabase/href-school/speak_rules.sql (helpers, row rules, grants)
The old project is only read, never changed: it stays as the fallback.

Settings come from scripts/.env.move (never commit it), see scripts/README-move.md:
  OLD_DATABASE_URL, NEW_DATABASE_URL           Postgres connection strings (Supabase: Connect > Session pooler)
  OLD_SUPABASE_URL, OLD_SERVICE_ROLE_KEY       old HreFSpeak project
  NEW_SUPABASE_URL, NEW_SERVICE_ROLE_KEY       href-school
Needs: pip install "psycopg[binary]" httpx
"""
import argparse
import csv
import os
import re
import secrets
import sys
import time
from pathlib import Path

try:
    import httpx
    import psycopg
    from psycopg import sql
except ImportError:
    sys.exit('Missing packages. Run: pip install "psycopg[binary]" httpx')

HERE = Path(__file__).resolve().parent
RULES_SQL = HERE.parent / "supabase" / "href-school" / "speak_rules.sql"
SCHEMA = "speak"
APP = "speak"
LOGIN_DOMAIN = "id.href.institute"
BUCKETS = {  # old bucket -> new bucket
    "recordings": "speak-recordings",
    "research-recordings": "speak-research",
}
REPORT = HERE / "move-report.csv"
TEACHERS_CSV = HERE / "teachers.csv"
NIS_FIXES_CSV = HERE / "nis-fixes.csv"  # login,correct_id: a student row whose NIS was typed wrong in HreFSpeak


# ------------------------------------------------------------------------------------------------ settings

def load_settings():
    env_file = HERE / ".env.move"
    if env_file.exists():
        for line in env_file.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    need = ["OLD_DATABASE_URL", "NEW_DATABASE_URL", "OLD_SUPABASE_URL", "OLD_SERVICE_ROLE_KEY",
            "NEW_SUPABASE_URL", "NEW_SERVICE_ROLE_KEY"]
    missing = [k for k in need if not os.environ.get(k)]
    if missing:
        sys.exit(f"Missing in scripts/.env.move: {', '.join(missing)}")
    return {k: os.environ[k].rstrip("/") for k in need}


def login_id_of(raw):
    t = re.sub(r"[^a-z0-9]", "", str(raw or "").lower())
    return re.sub(r"^0+(?=\d)", "", t) if t.isdigit() else t


def starting_password(lid):
    return lid.ljust(6, "0")


def say(msg=""):
    print(msg, flush=True)


# ------------------------------------------------------------------------------------------------ Supabase APIs

class Api:
    def __init__(self, url, key):
        self.url, self.key = url, key
        self.http = httpx.Client(timeout=httpx.Timeout(300, connect=30))

    def h(self, extra=None):
        return {"apikey": self.key, "Authorization": f"Bearer {self.key}", **(extra or {})}

    def all_users(self):
        out, page = {}, 1
        while True:
            r = self.http.get(f"{self.url}/auth/v1/admin/users", headers=self.h(), params={"page": page, "per_page": 1000})
            r.raise_for_status()
            users = r.json().get("users") or []
            for u in users:
                out[(u.get("email") or "").lower()] = u["id"]
            if len(users) < 1000:
                return out
            page += 1

    def create_user(self, payload):
        r = self.http.post(f"{self.url}/auth/v1/admin/users", headers=self.h(), json=payload)
        return r.status_code in (200, 201), (r.json() if r.headers.get("content-type", "").startswith("application/json") else {})

    def list_objects(self, bucket, prefix=""):
        """Every file path in a bucket (folders are walked)."""
        out, offset = [], 0
        while True:
            r = self.http.post(f"{self.url}/storage/v1/object/list/{bucket}", headers=self.h(),
                               json={"prefix": prefix, "limit": 1000, "offset": offset,
                                     "sortBy": {"column": "name", "order": "asc"}})
            if r.status_code == 400 and "not found" in r.text.lower():
                return None
            r.raise_for_status()
            items = r.json()
            for it in items:
                path = f"{prefix}/{it['name']}" if prefix else it["name"]
                if it.get("id") is None:
                    out.extend(self.list_objects(bucket, path) or [])
                else:
                    out.append((path, (it.get("metadata") or {}).get("mimetype") or "application/octet-stream"))
            if len(items) < 1000:
                return out
            offset += 1000

    def ensure_bucket(self, bucket):
        r = self.http.post(f"{self.url}/storage/v1/bucket", headers=self.h(),
                           json={"id": bucket, "name": bucket, "public": False})
        if r.status_code not in (200, 201) and "already exists" not in r.text.lower() and r.status_code != 409:
            r.raise_for_status()

    def download(self, bucket, path):
        r = self.http.get(f"{self.url}/storage/v1/object/{bucket}/{path}", headers=self.h())
        r.raise_for_status()
        return r.content

    def upload(self, bucket, path, data, mime):
        r = self.http.post(f"{self.url}/storage/v1/object/{bucket}/{path}", content=data,
                           headers=self.h({"Content-Type": mime, "x-upsert": "true"}))
        r.raise_for_status()


# ------------------------------------------------------------------------------------------------ reading the old project

def old_tables(old):
    return [r[0] for r in old.execute(
        "select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace "
        "where n.nspname = 'public' and c.relkind in ('r', 'p') order by 1").fetchall()]


def table_ddl(old, table):
    """CREATE TABLE (columns + primary/unique/check keys), foreign keys and indexes of public.<table>, for speak."""
    old.execute("set search_path = pg_catalog")  # so every name prints with its schema
    cols = old.execute("""
        select a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull,
               pg_get_expr(d.adbin, d.adrelid), a.attidentity, a.attgenerated
        from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where a.attrelid = %s::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum
    """, (f"public.{table}",)).fetchall()
    cons = old.execute("""
        select conname, contype, pg_get_constraintdef(oid), confrelid::regclass::text
        from pg_constraint where conrelid = %s::regclass order by contype, conname
    """, (f"public.{table}",)).fetchall()
    idx = old.execute("""
        select i.indexrelid::regclass::text, pg_get_indexdef(i.indexrelid)
        from pg_index i where i.indrelid = %s::regclass
          and not exists (select 1 from pg_constraint c where c.conindid = i.indexrelid)
    """, (f"public.{table}",)).fetchall()

    def to_speak(text):
        return re.sub(r"\bpublic\.", f"{SCHEMA}.", text or "")

    lines, copy_cols, sequences, identity = [], [], set(), []
    for name, typ, notnull, default, ident, generated in cols:
        line = f'"{name}" {to_speak(typ)}'
        if generated == "s":
            line += f" generated always as ({to_speak(default)}) stored"
        else:
            copy_cols.append(name)
            if ident:
                line += " generated by default as identity"
                identity.append(name)
            elif default:
                for seq in re.findall(r"nextval\('([^']+)'", default):
                    sequences.add(seq.split(".")[-1].strip('"'))
                line += f" default {to_speak(default)}"
        if notnull:
            line += " not null"
        lines.append(line)
    fks, skipped = [], []
    for name, kind, definition, target in cons:
        if kind == "f":
            if target and not target.startswith("public."):
                skipped.append(f"{table}.{name} -> {target}")
                continue
            fks.append(f'alter table {SCHEMA}."{table}" add constraint "{name}" {to_speak(definition)}')
        else:
            lines.append(f'constraint "{name}" {to_speak(definition)}')
    create = f'create table {SCHEMA}."{table}" (\n  ' + ",\n  ".join(lines) + "\n)"
    indexes = [to_speak(d) for _, d in idx]
    old.execute("reset search_path")
    return {"create": create, "fks": fks, "skipped_fks": skipped, "indexes": indexes, "columns": copy_cols,
            "sequences": sorted(sequences), "identity": identity}


def enum_types(old):
    return old.execute("""
        select t.typname, array_agg(e.enumlabel order by e.enumsortorder)
        from pg_type t join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace
        where n.nspname = 'public' group by t.typname
    """).fetchall()


def has_table(conn, schema, table):
    return conn.execute("select to_regclass(%s) is not null", (f"{schema}.{table}",)).fetchone()[0]


# ------------------------------------------------------------------------------------------------ matching people

def people_by_login(new):
    rows = new.execute("select id, login_id, full_name, status, auth_user_id from core.people").fetchall()
    return {r[1].lower(): {"id": r[0], "login_id": r[1], "full_name": r[2], "status": r[3], "auth_user_id": r[4]} for r in rows}


def read_teachers_csv():
    if not TEACHERS_CSV.exists():
        return {}
    with TEACHERS_CSV.open(newline="") as f:
        return {(r.get("email") or "").strip().lower(): (r.get("nik") or "").strip() for r in csv.DictReader(f)}


def read_nis_fixes():
    """{old login email: the student's real ID as written}, from scripts/nis-fixes.csv (optional)."""
    if not NIS_FIXES_CSV.exists():
        return {}
    with NIS_FIXES_CSV.open(newline="") as f:
        return {(r.get("login") or "").strip().lower(): (r.get("correct_id") or "").strip()
                for r in csv.DictReader(f) if (r.get("correct_id") or "").strip()}


def gather(old, new):
    """Students and teachers of the old project, each matched to the school list."""
    people = people_by_login(new)
    students = old.execute("""
        select s.id, s.full_name, s.school_id, s.removed_at, c.class_name, lower(u.email)
        from public.students s left join public.classes c on c.id = s.class_id
        left join auth.users u on u.id = s.id
    """).fetchall()
    fixes = read_nis_fixes()
    teachers = old.execute("""
        select t.id, t.full_name, t.status, t.is_admin, lower(u.email)
        from public.teachers t left join auth.users u on u.id = t.id order by t.full_name
    """).fetchall()
    nik_of = read_teachers_csv()

    out_students = []
    for sid, name, school_id, removed_at, class_name, email in students:
        fixed = fixes.get(email or "")
        if fixed:
            school_id = fixed
        lid = login_id_of(school_id)
        person = people.get(lid)
        state = ("no ID" if not lid else "new to the school list" if not person
                 else "left school" if person["status"] != "active" else "has a login" if person["auth_user_id"]
                 else "gets a login")
        out_students.append({"id": sid, "name": name, "school_id": school_id, "login_id": lid, "class": class_name,
                             "removed": removed_at is not None, "person": person, "state": state,
                             "fixed": bool(fixed)})
    out_teachers = []
    for tid, name, status, is_admin, email in teachers:
        nik = nik_of.get(email or "", "")
        lid = login_id_of(nik)
        person = people.get(lid) if lid else None
        if status != "approved":
            state = f"not moved ({status})"
        elif not lid:
            state = "no NIK in teachers.csv"
        elif not person:
            state = "new to the school list"
        elif person["status"] != "active":
            state = "left school"
        else:
            state = "has a login" if person["auth_user_id"] else "gets a login"
        out_teachers.append({"id": tid, "name": name, "email": email, "status": status, "is_admin": bool(is_admin),
                             "nik": nik, "login_id": lid, "person": person, "state": state})
    return out_students, out_teachers


# ------------------------------------------------------------------------------------------------ check


def db_connect(url):
    """Connect with Supabase's per-statement time limits switched off for this session only:
    copying activity_logs takes longer than the default limit."""
    conn = psycopg.connect(url)
    conn.execute("set statement_timeout = 0")
    conn.execute("set idle_in_transaction_session_timeout = 0")
    conn.commit()
    return conn

def cmd_check(cfg, args):
    oldapi = Api(cfg["OLD_SUPABASE_URL"], cfg["OLD_SERVICE_ROLE_KEY"])
    with db_connect(cfg["OLD_DATABASE_URL"]) as old, db_connect(cfg["NEW_DATABASE_URL"]) as new:
        tables = old_tables(old)
        say("Old project tables:")
        for t in tables:
            n = old.execute(sql.SQL("select count(*) from public.{}").format(sql.Identifier(t))).fetchone()[0]
            say(f"  {t:28} {n:>8} rows")

        blockers = []
        if not has_table(new, "core", "people") or not has_table(new, "core", "app_access"):
            sys.exit("href-school has no core.people / core.app_access: is NEW_DATABASE_URL the href-school project?")
        if new.execute("select to_regnamespace(%s) is not null", (SCHEMA,)).fetchone()[0]:
            n = new.execute("select count(*) from pg_tables where schemaname = %s", (SCHEMA,)).fetchone()[0]
            say(f"\nhref-school already has a schema '{SCHEMA}' with {n} tables (copy needs --replace to start over).")
        for (definition,) in new.execute(
                "select pg_get_constraintdef(oid) from pg_constraint "
                "where conrelid = 'core.app_access'::regclass and contype = 'c'").fetchall():
            if "app" in definition and "'track'" in definition and "'speak'" not in definition:
                blockers.append(f"core.app_access only allows some apps ({definition}); 'speak' must be added first")

        skipped = [s for t in tables for s in table_ddl(old, t)["skipped_fks"]]
        if skipped:
            say("\nLinks to the old project's logins that are dropped (logins are not copied): " + ", ".join(skipped))
        for name, labels in enum_types(old):
            say(f"Enum type copied: {name} {labels}")

        students, teachers = gather(old, new)
        n_fixed = sum(1 for s in students if s["fixed"])
        if n_fixed:
            say(f"\n{n_fixed} student rows take their ID from {NIS_FIXES_CSV.name}.")
        say("\nStudent rows (one per class):")
        for state in ("has a login", "gets a login", "new to the school list", "left school", "no ID"):
            rows = [s for s in students if s["state"] == state]
            people = {s["login_id"] for s in rows}
            say(f"  {state:24} {len(rows):>5} rows, {len(people):>4} people")
        say("\nTeachers:")
        for t in teachers:
            say(f"  {t['name'] or '?':30} {t['email'] or '-':36} NIK {t['nik'] or '-':14} {t['state']}"
                + ("  (admin)" if t["is_admin"] else ""))
        if not TEACHERS_CSV.exists():
            with TEACHERS_CSV.open("w", newline="") as f:
                w = csv.writer(f)
                w.writerow(["email", "name", "nik"])
                for t in teachers:
                    if t["status"] == "approved":
                        w.writerow([t["email"] or "", t["name"] or "", ""])
            say(f"\nWrote {TEACHERS_CSV.name}: fill in each approved teacher's NIK, then run check again.")
        if any(t["state"] == "no NIK in teachers.csv" for t in teachers):
            blockers.append("some approved teachers have no NIK in teachers.csv")

        scorers = old.execute("select count(distinct user_id) from public.research_scorers").fetchone()[0] \
            if "research_scorers" in tables else 0
        say(f"\nResearch scorer logins to make again: {scorers}")
        say("\nRecordings:")
        for ob, nb in BUCKETS.items():
            files = oldapi.list_objects(ob)
            say(f"  {ob} -> {nb}: " + ("bucket not found" if files is None else f"{len(files)} files"))

        with REPORT.open("w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["who", "name", "id", "class_or_email", "state"])
            for s in students:
                if s["state"] not in ("has a login", "gets a login"):
                    w.writerow(["student", s["name"], s["school_id"], s["class"], s["state"]
                                + (" (removed from class)" if s["removed"] else "")])
            for t in teachers:
                if t["state"] not in ("has a login", "gets a login") and t["status"] == "approved":
                    w.writerow(["teacher", t["name"], t["nik"], t["email"], t["state"]])
        say(f"\nPeople who need a look are listed in {REPORT.name}.")
        new_students = sum(1 for s in students if s["state"] == "new to the school list")
        if new_students:
            say(f"{new_students} student rows are not on the school list. Fix their NIS or add them to the list, "
                "or run copy with --add-new-people to add them as new people (like enrolling in the other apps).")
        if blockers:
            say("\nBLOCKED: " + "; ".join(blockers))
            return 1
        flags = []
        if new_students:
            flags.append("--add-new-people")
        if any(s["state"] in ("left school", "no ID") for s in students):
            flags.append("--allow-unmatched")
            say("Student rows of people who left school (or have no ID) are copied with their history but get no login.")
        say("\nNothing blocks the copy. On the switch-over evening run:")
        say("  python scripts/move_to_href_school.py copy " + " ".join(flags) +
            ("   (leave out --add-new-people if you fixed those students instead)" if new_students else ""))
        return 0


# ------------------------------------------------------------------------------------------------ copy

def ensure_login(new, api, users, person_row, lid, name, typed, class_or_unit, kind):
    """The person on the school list with a login (made when missing). Returns (person_id, auth_id, created)."""
    email = f"{lid}@{LOGIN_DOMAIN}"
    if person_row and person_row["auth_user_id"]:
        return person_row["id"], person_row["auth_user_id"], False
    full_name = (person_row or {}).get("full_name") or name
    auth_id, created = users.get(email), False
    if not auth_id:
        ok, body = api.create_user({
            "email": email, "password": starting_password(lid), "email_confirm": True,
            "user_metadata": {"full_name": full_name},
            "app_metadata": {"person_login_id": lid, "kind": kind, "must_change_password": True}})
        if not ok:
            raise RuntimeError(f"login for {lid} not made: {body}")
        auth_id, created = body["id"], True
        users[email] = auth_id
    if person_row:
        new.execute("update core.people set auth_user_id = %s, updated_at = now() where id = %s", (auth_id, person_row["id"]))
        person_row["auth_user_id"] = auth_id
        return person_row["id"], auth_id, created
    pid = new.execute("""
        insert into core.people (login_id, id_as_written, kind, full_name, class_or_unit, auth_user_id)
        values (%s, %s, %s, %s, %s, %s)
        on conflict (login_id) do update set auth_user_id = excluded.auth_user_id, updated_at = now()
        returning id""", (lid, typed, kind, full_name, class_or_unit or "", auth_id)).fetchone()[0]
    return pid, auth_id, created


def with_retries(step, what, tries=5):
    """Storage sometimes stalls on a big file: wait and try again before giving up."""
    for n in range(1, tries + 1):
        try:
            return step()
        except (httpx.TimeoutException, httpx.NetworkError, httpx.RemoteProtocolError) as e:
            if n == tries:
                raise
            wait = 5 * n
            say(f"    {what}: {type(e).__name__}, trying again in {wait}s ({n}/{tries - 1})")
            time.sleep(wait)


def copy_files(cfg):
    oldapi = Api(cfg["OLD_SUPABASE_URL"], cfg["OLD_SERVICE_ROLE_KEY"])
    newapi = Api(cfg["NEW_SUPABASE_URL"], cfg["NEW_SERVICE_ROLE_KEY"])
    # The file lists come from each database's storage.objects table: the storage list API walks folder by
    # folder and can stall on a busy project.
    with db_connect(cfg["OLD_DATABASE_URL"]) as old, db_connect(cfg["NEW_DATABASE_URL"]) as new:
        def listing(conn, bucket):
            return [(name, mime or "application/octet-stream") for name, mime in conn.execute(
                "select name, metadata->>'mimetype' from storage.objects where bucket_id = %s order by name",
                (bucket,)).fetchall()]
        old_buckets = {r[0] for r in old.execute("select id from storage.buckets").fetchall()}
        lists = {ob: (listing(old, ob) if ob in old_buckets else None, {p for p, _ in listing(new, nb)})
                 for ob, nb in BUCKETS.items()}
    for ob, nb in BUCKETS.items():
        files, have = lists[ob]
        if files is None:
            say(f"  {ob}: not in the old project, skipped")
            continue
        with_retries(lambda: newapi.ensure_bucket(nb), nb)
        todo = [(p, m) for p, m in files if p not in have]
        say(f"  {ob} -> {nb}: {len(files)} files, {len(todo)} to copy")
        for i, (path, mime) in enumerate(todo, 1):
            with_retries(lambda: newapi.upload(nb, path, oldapi.download(ob, path), mime), path)
            if i % 100 == 0:
                say(f"    {i}/{len(todo)}")


def cmd_copy(cfg, args):
    newapi = Api(cfg["NEW_SUPABASE_URL"], cfg["NEW_SERVICE_ROLE_KEY"])
    with db_connect(cfg["OLD_DATABASE_URL"]) as old, db_connect(cfg["NEW_DATABASE_URL"]) as new:
        students, teachers = gather(old, new)
        problems = []
        if any(t["state"] == "no NIK in teachers.csv" for t in teachers):
            problems.append("approved teachers without a NIK in teachers.csv")
        unmatched = [s for s in students if s["state"] in ("left school", "no ID")
                     or (s["state"] == "new to the school list" and not args.add_new_people)]
        if unmatched and not args.allow_unmatched:
            problems.append(f"{len(unmatched)} student rows cannot be linked (see check)")
        if problems:
            sys.exit("Not copied: " + "; ".join(problems) + ". Run check, fix, or pass --allow-unmatched.")

        exists = new.execute("select to_regnamespace(%s) is not null", (SCHEMA,)).fetchone()[0]
        if exists and not args.replace:
            sys.exit(f"href-school already has a schema '{SCHEMA}'. Pass --replace to drop it and copy again.")

        tables = old_tables(old)
        ddl = {t: table_ddl(old, t) for t in tables}
        say("1/7 Making the tables")
        with new.transaction():
            if exists:
                new.execute(sql.SQL("drop schema {} cascade").format(sql.Identifier(SCHEMA)))
            new.execute(sql.SQL("create schema {}").format(sql.Identifier(SCHEMA)))
            for name, labels in enum_types(old):
                new.execute(sql.SQL("create type {}.{} as enum ({})").format(
                    sql.Identifier(SCHEMA), sql.Identifier(name), sql.SQL(", ").join(map(sql.Literal, labels))))
            for t in tables:
                for seq in ddl[t]["sequences"]:
                    new.execute(sql.SQL("create sequence if not exists {}.{}").format(sql.Identifier(SCHEMA), sql.Identifier(seq)))
                new.execute(ddl[t]["create"])

            say("2/7 Copying rows")
            for t in tables:
                cols = sql.SQL(", ").join(map(sql.Identifier, ddl[t]["columns"]))
                n = 0
                with old.cursor().copy(sql.SQL("copy public.{} ({}) to stdout").format(sql.Identifier(t), cols)) as src, \
                        new.cursor().copy(sql.SQL("copy {}.{} ({}) from stdin").format(sql.Identifier(SCHEMA), sql.Identifier(t), cols)) as dst:
                    for block in src:
                        dst.write(block)
                n = new.execute(sql.SQL("select count(*) from {}.{}").format(sql.Identifier(SCHEMA), sql.Identifier(t))).fetchone()[0]
                say(f"  {t:28} {n:>8}")
                for seq in ddl[t]["sequences"]:
                    new.execute(sql.SQL("select setval({}, greatest(1, (select count(*) from {}.{})))").format(
                        sql.Literal(f"{SCHEMA}.{seq}"), sql.Identifier(SCHEMA), sql.Identifier(t)))
                for col in ddl[t]["identity"]:
                    new.execute(sql.SQL("select setval(pg_get_serial_sequence({}, {}), coalesce(max({}), 0) + 1, false) from {}.{}").format(
                        sql.Literal(f"{SCHEMA}.{t}"), sql.Literal(col), sql.Identifier(col), sql.Identifier(SCHEMA), sql.Identifier(t)))

            new.execute(f"alter table {SCHEMA}.students add column if not exists person_id uuid references core.people(id)")
            new.execute(f"alter table {SCHEMA}.teachers add column if not exists person_id uuid references core.people(id)")
            new.execute(f"create index if not exists idx_students_person on {SCHEMA}.students(person_id)")
            # "change your first password" now lives on the shared login (app_metadata), not on the student row
            new.execute(f"update {SCHEMA}.students set requires_password_change = false")

            say("3/7 Linking students and teachers to the school list")
            users = newapi.all_users()
            made = 0
            people = people_by_login(new)
            linked = {}
            for s in students:
                lid = s["login_id"]
                if not lid or (s["person"] and s["person"]["status"] != "active"):
                    continue
                if not s["person"] and not args.add_new_people:
                    continue
                if lid not in linked:
                    pid, auth_id, created = ensure_login(new, newapi, users, people.get(lid), lid, s["name"],
                                                         s["school_id"], s["class"], "student")
                    people.setdefault(lid, {"id": pid, "auth_user_id": auth_id, "status": "active", "full_name": s["name"]})
                    linked[lid] = pid
                    made += created
                new.execute(f"update {SCHEMA}.students set person_id = %s where id = %s", (linked[lid], s["id"]))
                if s["fixed"]:
                    new.execute(f"update {SCHEMA}.students set school_id = %s where id = %s", (s["school_id"], s["id"]))
            say(f"  {len(linked)} students linked, {made} new logins")

            teacher_cols = [r[0] for r in new.execute("""
                select table_name from information_schema.columns
                where table_schema = %s and column_name = 'teacher_id'""", (SCHEMA,)).fetchall()]
            for t in teachers:
                if t["status"] != "approved" or not t["login_id"]:
                    continue
                pid, auth_id, created = ensure_login(new, newapi, users, people.get(t["login_id"]), t["login_id"],
                                                     t["name"], t["nik"], "", "staff")
                # the teacher row takes the shared login's id, so "my classes" (teacher_id = auth.uid()) still works
                for table in teacher_cols:
                    new.execute(sql.SQL("update {}.{} set teacher_id = %s where teacher_id = %s").format(
                        sql.Identifier(SCHEMA), sql.Identifier(table)), (auth_id, t["id"]))
                new.execute(f"update {SCHEMA}.teachers set id = %s, person_id = %s where id = %s", (auth_id, pid, t["id"]))
                new.execute("""insert into core.app_access (person_id, app, role) values (%s, %s, %s)
                               on conflict (person_id, app) do update set role = excluded.role""",
                            (pid, APP, "admin" if t["is_admin"] else "teacher"))
                say(f"  teacher {t['name']}: {'admin' if t['is_admin'] else 'teacher'}" + (", new login" if created else ""))

            say("4/7 HreFSpeak access for students")
            n = new.execute(f"""
                insert into core.app_access (person_id, app, role)
                select distinct person_id, %s, 'student' from {SCHEMA}.students
                where person_id is not null and removed_at is null
                on conflict (person_id, app) do nothing""", (APP,)).rowcount
            say(f"  {n} students given access")

            say("5/7 Research scorer logins")
            if "research_scorers" in tables:
                ids = [r[0] for r in new.execute(f"select distinct user_id from {SCHEMA}.research_scorers").fetchall()]
                old_users = {r[0]: r for r in old.execute(
                    "select id, lower(email), raw_user_meta_data from auth.users where id = any(%s)", (ids,)).fetchall()}
                for uid in ids:
                    _, email, meta = old_users.get(uid, (uid, None, {}))
                    if not email:
                        say(f"  scorer {uid}: no login in the old project, skipped")
                        continue
                    if email in users:
                        new_id = users[email]
                    else:
                        payload = {"id": str(uid), "email": email, "password": secrets.token_urlsafe(18),
                                   "email_confirm": True, "user_metadata": meta or {}, "app_metadata": {"kind": "scorer"}}
                        ok, body = newapi.create_user(payload)
                        if not ok:
                            raise RuntimeError(f"scorer login {email} not made: {body}")
                        new_id = body["id"]
                        users[email] = new_id
                    if str(new_id) != str(uid):
                        new.execute(f"update {SCHEMA}.research_scorers set user_id = %s where user_id = %s", (new_id, uid))
                        if has_table(new, SCHEMA, "research_human_scores"):
                            new.execute(f"update {SCHEMA}.research_human_scores set scorer_id = %s where scorer_id = %s", (new_id, uid))
                say(f"  {len(ids)} scorer logins (the teacher sets each a new password in the Research tab)")

            say("6/7 Keys and indexes")
            for t in tables:
                for statement in ddl[t]["fks"] + ddl[t]["indexes"]:
                    new.execute(statement)

        say("7/7 Row rules and grants")
        new.execute(RULES_SQL.read_text())
        new.commit()

    if args.skip_files:
        say("Recordings skipped (--skip-files). Run: python scripts/move_to_href_school.py files")
    else:
        say("Copying recordings")
        copy_files(cfg)
    say("\nDone. Next: add 'speak' to Exposed schemas (href-school > Project Settings > Data API), "
        "then switch the backend and Vercel settings (scripts/README-move.md).")
    return 0


def cmd_files(cfg, args):
    copy_files(cfg)
    return 0


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("command", choices=["check", "copy", "files"])
    p.add_argument("--replace", action="store_true", help="drop href-school's speak schema and copy again")
    p.add_argument("--add-new-people", action="store_true", help="add students missing from the school list as new people")
    p.add_argument("--allow-unmatched", action="store_true", help="copy even if some student rows cannot be linked")
    p.add_argument("--skip-files", action="store_true", help="copy the database only")
    args = p.parse_args()
    cfg = load_settings()
    return {"check": cmd_check, "copy": cmd_copy, "files": cmd_files}[args.command](cfg, args)


if __name__ == "__main__":
    sys.exit(main())
