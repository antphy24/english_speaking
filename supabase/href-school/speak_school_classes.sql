-- HreFSpeak classes can follow a school class from the Portal's class list (href-institute
-- supabase/classes/02_setup.sql and 04_roles.sql must have run first). Run in the href-school SQL editor. Safe to run
-- again.
--
-- A teacher links a Speak class to a school class (or not: unlinked classes work as before). A linked class's
-- student list then follows the school class: a student who joins it is added (with HreFSpeak student access), a
-- student who moves away or leaves school is hidden from it (removed_at; their results stay). Only the class's
-- students count: its teachers and staff (core.class_members.role 'teacher' or 'staff') are never added as students.

alter table speak.classes add column if not exists school_class_id uuid references core.classes (id) on delete set null;
create index if not exists classes_school_class on speak.classes (school_class_id);

-- Brings one person's rows in one linked Speak class in line with the school class.
create or replace function speak.sync_school_member(p_speak_class uuid, p_person uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_school uuid;
  v_in boolean;
  p record;
begin
  select c.school_class_id into v_school from speak.classes c where c.id = p_speak_class;
  if v_school is null then return; end if;
  select exists (
    select 1 from core.class_members m join core.people pp on pp.id = m.person_id
    where m.class_id = v_school and m.person_id = p_person and m.left_on is null and m.role = 'student'
      and pp.status = 'active'
  ) into v_in;
  if v_in then
    select pp.full_name, coalesce(pp.id_as_written, pp.login_id) as nis into p from core.people pp where pp.id = p_person;
    if exists (select 1 from speak.students s where s.class_id = p_speak_class and s.person_id = p_person) then
      update speak.students set removed_at = null where class_id = p_speak_class and person_id = p_person and removed_at is not null;
    else
      insert into speak.students (id, full_name, school_id, class_id, person_id, requires_password_change)
      values (gen_random_uuid(), p.full_name, p.nis, p_speak_class, p_person, false);
    end if;
    -- HreFSpeak student access, unless they already have a role there.
    insert into core.app_access (person_id, app, role) values (p_person, 'speak', 'student')
    on conflict (person_id, app) do nothing;
  else
    update speak.students set removed_at = now()
    where class_id = p_speak_class and person_id = p_person and removed_at is null;
    -- No HreFSpeak class left: the student role goes (teachers and admins keep theirs).
    if not exists (select 1 from speak.students s where s.person_id = p_person and s.removed_at is null) then
      delete from core.app_access where person_id = p_person and app = 'speak' and role = 'student';
    end if;
  end if;
end;
$$;

-- Brings a whole linked Speak class in line (after linking).
create or replace function speak.sync_school_class(p_speak_class uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_school uuid;
  r record;
begin
  select c.school_class_id into v_school from speak.classes c where c.id = p_speak_class;
  if v_school is null then return; end if;
  for r in
    select m.person_id from core.class_members m where m.class_id = v_school and m.left_on is null and m.role = 'student'
    union
    select s.person_id from speak.students s where s.class_id = p_speak_class and s.removed_at is null and s.person_id is not null
  loop
    perform speak.sync_school_member(p_speak_class, r.person_id);
  end loop;
end;
$$;

-- A change of school class (made in the Portal) reaches every Speak class linked to the old or new class.
create or replace function speak.follow_class_members()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  -- A teacher or staff member joining or leaving a school class changes nothing in HreFSpeak.
  if coalesce(new.role, old.role) <> 'student' and (tg_op <> 'UPDATE' or old.role <> 'student') then
    return null;
  end if;
  for r in
    select c.id, coalesce(new.person_id, old.person_id) as person_id from speak.classes c
    where c.school_class_id in (new.class_id, old.class_id)
  loop
    perform speak.sync_school_member(r.id, r.person_id);
  end loop;
  return null;
end;
$$;
drop trigger if exists speak_follow_class_members on core.class_members;
create trigger speak_follow_class_members after insert or update or delete on core.class_members
  for each row execute function speak.follow_class_members();

-- The teacher of a Speak class (or a HreFSpeak admin) links it to a school class, or unlinks it (null).
-- Unlinking keeps the students as they are.
create or replace function speak.link_school_class(p_class uuid, p_school_class uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (speak.is_admin() or exists (select 1 from speak.classes c where c.id = p_class and c.teacher_id = auth.uid())) then
    raise exception 'Only the teacher of this class can link it.' using errcode = '42501';
  end if;
  if p_school_class is not null and not exists (select 1 from core.classes k where k.id = p_school_class and k.status = 'active') then
    raise exception 'That school class is not on the list.' using errcode = '22023';
  end if;
  update speak.classes set school_class_id = p_school_class where id = p_class;
  perform speak.sync_school_class(p_class);
end;
$$;

revoke all on function speak.sync_school_member(uuid, uuid), speak.sync_school_class(uuid), speak.follow_class_members()
  from public, anon, authenticated;
revoke all on function speak.link_school_class(uuid, uuid) from public, anon;
grant execute on function speak.link_school_class(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
