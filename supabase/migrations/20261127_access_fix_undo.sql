-- Undo hrefspeak-access-fix.sql: puts the old (open) rules back.
begin;
drop trigger if exists hs_guard_teacher_row on public.teachers;
drop trigger if exists hs_guard_student_row on public.students;
drop policy if exists "Approved teachers can view all assessments" on public.assessments;
create policy "Teachers can view all assessments" on public.assessments for select to authenticated
  using (exists (select 1 from public.teachers where teachers.id = auth.uid()));
drop policy if exists "Students can view classmates" on public.students;
drop policy if exists "Approved teachers can view all students" on public.students;
create policy "Authenticated users can view all students" on public.students for select to authenticated using (true);
drop function if exists public.hs_guard_teacher_row();
drop function if exists public.hs_guard_student_row();
commit;
