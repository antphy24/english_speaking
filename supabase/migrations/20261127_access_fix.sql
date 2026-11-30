-- HreFSpeak: close the account and access gaps (run once in the hrefSpeak SQL Editor).
-- Safe to run again. Changes only access rules; no student, teacher or result data is changed.
-- Undo: see hrefspeak-access-fix-undo.sql
begin;

-- ---------------------------------------------------------------- helpers
-- "security definer" so the rules below can look at teachers/students without tripping over their own rules.

create or replace function public.hs_is_approved_teacher() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.teachers where id = auth.uid() and status = 'approved');
$$;

create or replace function public.hs_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.teachers where id = auth.uid() and is_admin = true);
$$;

create or replace function public.hs_my_class_id() returns public.students.class_id%type
language sql stable security definer set search_path = public as $$
  select class_id from public.students where id = auth.uid();
$$;

-- True for requests from the app's browser side (anon / logged-in users). False for the backend's
-- service role and for the SQL Editor, which are trusted. Reads the request's JWT role, which (unlike
-- current_user) stays the same inside security definer functions.
create or replace function public.hs_is_browser_request() returns boolean
language sql stable as $$
  select coalesce(auth.role(), '') in ('anon', 'authenticated');
$$;

-- ---------------------------------------------------------------- 1. teachers cannot approve themselves
-- Before: "Allow teachers to update own profile" let a pending teacher set status = 'approved' and is_admin = true
-- on their own row, and the open insert rules let anyone create a row that was already approved.
-- After: from the browser, only an admin can change status or is_admin; a new row always starts pending.

create or replace function public.hs_guard_teacher_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.hs_is_browser_request() or public.hs_is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.is_admin := false;
  elsif new.status is distinct from old.status
     or new.is_admin is distinct from old.is_admin
     or new.id is distinct from old.id then
    raise exception 'Only an admin can change approval or admin rights.';
  end if;
  return new;
end;
$$;

drop trigger if exists hs_guard_teacher_row on public.teachers;
create trigger hs_guard_teacher_row
  before insert or update on public.teachers
  for each row execute function public.hs_guard_teacher_row();

-- ---------------------------------------------------------------- 2. only approved teachers see all results
-- Before: any row in teachers (including the 12 pending sign-ups) could read every assessment.

drop policy if exists "Teachers can view all assessments" on public.assessments;
drop policy if exists "Approved teachers can view all assessments" on public.assessments;
create policy "Approved teachers can view all assessments"
  on public.assessments for select to authenticated
  using (public.hs_is_approved_teacher());

-- ---------------------------------------------------------------- 3. students see only their own class
-- Before: every logged-in account could read every student's name, class and NIS.
-- Kept: own row ("Allow students to view their own student profile"), teachers' own classes
-- ("Allow teachers to manage students in their classes"). Added: classmates (the leaderboard needs them)
-- and approved teachers.

drop policy if exists "Authenticated users can view all students" on public.students;
drop policy if exists "Students can view classmates" on public.students;
drop policy if exists "Approved teachers can view all students" on public.students;
create policy "Students can view classmates"
  on public.students for select to authenticated
  using (class_id = public.hs_my_class_id());
create policy "Approved teachers can view all students"
  on public.students for select to authenticated
  using (public.hs_is_approved_teacher());

-- ---------------------------------------------------------------- 4. students cannot edit their own profile
-- Before: a student could change their own class, name, NIS or flags.
-- After: on their own row a student may change only requires_password_change (the app clears it after the
-- first-login password change). Teachers and the backend are not affected.

create or replace function public.hs_guard_student_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.hs_is_browser_request() or auth.uid() is distinct from old.id then
    return new;
  end if;
  if (to_jsonb(new) - 'requires_password_change' - 'updated_at')
     is distinct from (to_jsonb(old) - 'requires_password_change' - 'updated_at') then
    raise exception 'Students cannot change their profile. Ask your teacher.';
  end if;
  return new;
end;
$$;

drop trigger if exists hs_guard_student_row on public.students;
create trigger hs_guard_student_row
  before update on public.students
  for each row execute function public.hs_guard_student_row();

commit;

-- ---------------------------------------------------------------- after running: who is who
-- Every teacher row with its login and role. Reject or delete the pending ones that are not teachers
-- (Admin page, or: update public.teachers set status = 'rejected' where id = '...';).
select t.full_name, u.email, t.status, t.is_admin, u.raw_user_meta_data->>'role' as login_role, u.created_at
from public.teachers t
left join auth.users u on u.id = t.id
order by t.status, u.created_at;
