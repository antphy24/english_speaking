-- Links the HreFSpeak classes to their school class (one time, 11 Dec 2026). Run AFTER speak_school_classes.sql.
-- Matched on the Speak class code, so spelling differences (AL HADI / XII Al Haadi) do not matter.
-- After linking, each class's student list follows the school class: students in the school class are added,
-- students who are not are hidden from that Speak class (removed_at; their results stay).
-- The result lists each class: students before, after, added and hidden (people, not rows; rows with no person are left as they are).

drop table if exists pg_temp.link_map, pg_temp.link_before;
create temp table link_map (code text, school_name text);
insert into link_map values
  ('10ALIM', 'X Al Alim'), ('10FATT', 'X Al Fattah'), ('10HAKA', 'X Al Hakam'), ('10MAJI', 'X Al Maajid'),
  ('11HAFI', 'XI Al Hafidz'), ('11HALI', 'XI Al Halim'), ('11HAMI', 'XI Al Hamid'), ('11HASI', 'XI Al Hasiib'),
  ('12HADI', 'XII Al Haadi'), ('12WAHI', 'XII Al Waahid'), ('12WAJI', 'XII Al Waajid'), ('SIRAH1', 'SMP SIRAH');

create temp table link_before as
select c.id, c.class_name, l.school_name, k.id as school_id,
       (select array_agg(distinct s.person_id) from speak.students s where s.class_id = c.id and s.removed_at is null and s.person_id is not null) as before
from link_map l
join speak.classes c on c.class_code = l.code
left join core.classes k on k.name = l.school_name and k.school_year = core.school_year();

do $$
declare r record;
begin
  for r in select * from link_before where school_id is not null loop
    update speak.classes set school_class_id = r.school_id where id = r.id;
    perform speak.sync_school_class(r.id);
  end loop;
end $$;

select b.class_name as speak_class, coalesce(b.school_name || case when b.school_id is null then ' (NOT FOUND, not linked)' else '' end, '') as school_class,
       coalesce(cardinality(b.before), 0) as before,
       (select count(distinct s.person_id) from speak.students s where s.class_id = b.id and s.removed_at is null) as after,
       (select count(distinct s.person_id) from speak.students s where s.class_id = b.id and s.removed_at is null
          and not (s.person_id = any(coalesce(b.before, '{}')))) as added,
       (select count(*) from unnest(coalesce(b.before, '{}')) p
          where not exists (select 1 from speak.students s where s.class_id = b.id and s.person_id = p and s.removed_at is null)) as hidden
from link_before b
order by b.school_name;
