-- HreFSpeak: removing a student no longer deletes their history. Run in the hrefSpeak SQL Editor
-- BEFORE deploying the new backend and frontend (they use the removed_at column). Safe to run again.
begin;

-- 1. "Removed from the class" is now a mark on the student, not a deleted account.
alter table public.students add column if not exists removed_at timestamptz;
create index if not exists idx_students_class_active on public.students(class_id) where removed_at is null;

-- 2. Safety net: anything that points at a student (assessments, activity logs, research attempts, ...) no
--    longer disappears when the student row is deleted; the delete is refused instead. This also protects
--    against deleting a student's login in the Supabase dashboard by mistake.
do $$
declare
  c record;
  def text;
begin
  for c in
    select con.conname, con.conrelid::regclass as tbl, pg_get_constraintdef(con.oid) as condef
    from pg_constraint con
    where con.contype = 'f'
      and con.confrelid = 'public.students'::regclass
      and con.confdeltype = 'c'
  loop
    def := replace(c.condef, 'ON DELETE CASCADE', 'ON DELETE RESTRICT');
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
    execute format('alter table %s add constraint %I %s', c.tbl, c.conname, def);
    raise notice 'Now RESTRICT: %.%', c.tbl, c.conname;
  end loop;
end $$;

commit;

-- Check: every row should now say RESTRICT.
select con.conrelid::regclass as "table", con.conname as "constraint",
       case con.confdeltype when 'c' then 'CASCADE' when 'r' then 'RESTRICT' when 'a' then 'NO ACTION' when 'n' then 'SET NULL' else con.confdeltype::text end as on_delete
from pg_constraint con
where con.contype = 'f' and con.confrelid = 'public.students'::regclass
order by 1;
