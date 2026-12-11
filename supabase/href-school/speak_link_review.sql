-- Read only. Run after speak_link_by_name.sql to see who the link changed (11 Dec 2026).
-- One line per student: hidden today, or a Speak row with no school person (left as it was).
-- school_class_now = the student's class on the school list; speak_classes_now = Speak classes they still see.
-- A hidden student with an empty speak_classes_now has no HreFSpeak class any more.
select case when s.person_id is null then '2 no school person (unchanged)' else '1 hidden' end as what,
       c.class_name as speak_class, s.full_name, s.school_id as nis,
       (select k.name from core.class_members m join core.classes k on k.id = m.class_id
         where m.person_id = s.person_id and m.left_on is null) as school_class_now,
       (select p.status from core.people p where p.id = s.person_id) as status,
       (select string_agg(distinct c2.class_name, ', ') from speak.students s2 join speak.classes c2 on c2.id = s2.class_id
         where s2.person_id = s.person_id and s2.removed_at is null) as speak_classes_now
from speak.students s
join speak.classes c on c.id = s.class_id
where c.school_class_id is not null
  and (s.person_id is null or (s.removed_at is not null and s.removed_at > now() - interval '2 days'))
order by what, c.class_name, s.full_name;
