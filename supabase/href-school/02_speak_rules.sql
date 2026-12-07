-- HreFSpeak on href-school: helpers, row rules and grants for the `speak` schema.
-- The copy script (scripts/move_to_href_school.py) runs this file after it has copied the tables. It is safe to run
-- again: every rule on a speak table is dropped and made again from this file, so this file is the whole truth.
--
-- Who is who:
--   * a login is shared by every HreF app; the person behind it is core.people.auth_user_id = auth.uid()
--   * HreFSpeak access is core.app_access with app = 'speak' and role 'student', 'teacher' or 'admin'
--   * a student has one speak.students row per class (person_id points at core.people); removed_at hides a row
--   * speak.teachers.id is the teacher's login id, so classes.teacher_id = auth.uid() still means "my class"
--   * research tables have no rules on purpose: only the backend (service role) reads and writes them
begin;

-- ---------------------------------------------------------------- helpers
-- "security definer" so the rules can look at core.people and speak.students without tripping over their own rules.

create or replace function speak.my_person_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.id from core.people p where p.auth_user_id = auth.uid() and p.status = 'active' limit 1;
$$;

create or replace function speak.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select a.role from core.app_access a where a.person_id = speak.my_person_id() and a.app = 'speak';
$$;

create or replace function speak.is_teacher() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(speak.my_role() in ('teacher', 'admin'), false)
     and exists (select 1 from speak.teachers t where t.id = auth.uid());
$$;

create or replace function speak.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(speak.my_role() = 'admin', false);
$$;

-- True when this student row (one class) belongs to the signed-in person and is not removed.
create or replace function speak.is_my_student(sid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from speak.students s
                 where s.id = sid and s.removed_at is null and s.person_id = speak.my_person_id());
$$;

create or replace function speak.my_class_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select s.class_id from speak.students s where s.person_id = speak.my_person_id() and s.removed_at is null;
$$;

-- The signed-in student's classes (newest first). The app calls it as rpc('my_students') and can embed the class.
create or replace function speak.my_students() returns setof speak.students
language sql stable security definer set search_path = '' as $$
  select s.* from speak.students s
  where s.person_id = speak.my_person_id() and s.removed_at is null
  order by s.created_at desc;
$$;

-- True for requests from the browser (anon / logged-in users); false for the backend's service role and the
-- SQL Editor, which are trusted.
create or replace function speak.is_browser_request() returns boolean
language sql stable as $$
  select coalesce(auth.role(), '') in ('anon', 'authenticated');
$$;

create or replace function speak.update_updated_at_column() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- From the browser a teacher may rename a student or set their flags, but never move the row to another person.
create or replace function speak.guard_student_row() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if speak.is_browser_request()
     and (new.id is distinct from old.id or new.person_id is distinct from old.person_id) then
    raise exception 'A student row cannot be moved to another person.';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------- updated_at and guards
do $$
declare t record;
begin
  for t in select c.table_name from information_schema.columns c
           where c.table_schema = 'speak' and c.column_name = 'updated_at'
             and c.table_name in (select table_name from information_schema.tables
                                  where table_schema = 'speak' and table_type = 'BASE TABLE')
  loop
    execute format('drop trigger if exists update_%1$s_updated_at on speak.%1$I', t.table_name);
    execute format('create trigger update_%1$s_updated_at before update on speak.%1$I
                    for each row execute function speak.update_updated_at_column()', t.table_name);
  end loop;
end $$;

drop trigger if exists hs_guard_student_row on speak.students;
create trigger hs_guard_student_row before update on speak.students
  for each row execute function speak.guard_student_row();

-- ---------------------------------------------------------------- rules: start from none
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies where schemaname = 'speak'
  loop
    execute format('drop policy %I on speak.%I', p.policyname, p.tablename);
  end loop;
  for p in select table_name as tablename from information_schema.tables
           where table_schema = 'speak' and table_type = 'BASE TABLE'
  loop
    execute format('alter table speak.%I enable row level security', p.tablename);
  end loop;
end $$;

-- teachers: their own row; admins see all. Rows are made by the backend on a teacher's first visit.
create policy "Teachers see own row, admins all" on speak.teachers for select to authenticated
  using (id = auth.uid() or speak.is_admin());

-- students: own rows, classmates (leaderboard), and teachers. Teachers edit students of their own classes.
create policy "Students see own rows and classmates" on speak.students for select to authenticated
  using (speak.is_my_student(id) or class_id in (select speak.my_class_ids()));
create policy "Teachers see all students" on speak.students for select to authenticated
  using (speak.is_teacher());
create policy "Teachers edit students of their classes" on speak.students for update to authenticated
  using (speak.is_teacher() and exists (select 1 from speak.classes c
                                         where c.id = students.class_id and c.teacher_id = auth.uid()))
  with check (speak.is_teacher() and exists (select 1 from speak.classes c
                                              where c.id = students.class_id and c.teacher_id = auth.uid()));

-- classes: every signed-in user may read (class name and level for the practice page); teachers manage their own.
create policy "Signed-in users read classes" on speak.classes for select to authenticated using (true);
create policy "Teachers manage own classes" on speak.classes for all to authenticated
  using (teacher_id = auth.uid() and speak.is_teacher())
  with check (teacher_id = auth.uid() and speak.is_teacher());

-- assessments: a student adds and reads their own, reads classmates' (leaderboard); teachers read all.
create policy "Students add own assessments" on speak.assessments for insert to authenticated
  with check (speak.is_my_student(student_id));
create policy "Students read own and classmates assessments" on speak.assessments for select to authenticated
  using (speak.is_my_student(student_id)
         or student_id in (select s.id from speak.students s where s.class_id in (select speak.my_class_ids())));
create policy "Teachers read all assessments" on speak.assessments for select to authenticated
  using (speak.is_teacher());

-- activity_logs: a student adds and reads their own; teachers read their classes'.
create policy "Students add own activity" on speak.activity_logs for insert to authenticated
  with check (speak.is_my_student(student_id));
create policy "Students read own activity" on speak.activity_logs for select to authenticated
  using (speak.is_my_student(student_id));
create policy "Teachers read their classes activity" on speak.activity_logs for select to authenticated
  using (speak.is_teacher() and exists (select 1 from speak.classes c
                                         where c.id = activity_logs.class_id and c.teacher_id = auth.uid()));

-- custom_materials: every signed-in user may read; teachers manage their classes', admins the shared ones.
create policy "Signed-in users read materials" on speak.custom_materials for select to authenticated using (true);
create policy "Teachers manage materials" on speak.custom_materials for all to authenticated
  using (speak.is_teacher() and (
           exists (select 1 from speak.classes c where c.id = custom_materials.class_id and c.teacher_id = auth.uid())
           or (class_id is null and speak.is_admin())))
  with check (speak.is_teacher() and (
           exists (select 1 from speak.classes c where c.id = custom_materials.class_id and c.teacher_id = auth.uid())
           or (class_id is null and speak.is_admin())));

-- ---------------------------------------------------------------- grants
grant usage on schema speak to anon, authenticated, service_role;
revoke all on all tables in schema speak from anon;
grant select, insert, update, delete on all tables in schema speak to authenticated;
grant all on all tables in schema speak to service_role;
grant usage, select on all sequences in schema speak to authenticated, service_role;
alter default privileges in schema speak grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema speak grant all on tables to service_role;

revoke execute on all functions in schema speak from public, anon;
grant execute on all functions in schema speak to authenticated, service_role;

commit;

-- PostgREST reads the new schema and rules after this:
notify pgrst, 'reload schema';
