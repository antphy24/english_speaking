-- HreFSpeak: close the class-code lookup that showed every student's name and School ID before sign-in.
-- Run in the hrefSpeak SQL Editor only AFTER the new frontend (login with class code + School ID) is live:
-- the old login page needs this function.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'get_students_by_class_code'
  loop
    execute format('revoke execute on function %s from anon, authenticated, public', f.sig);
    raise notice 'Closed %', f.sig;
  end loop;
end $$;

-- Check: anon_can_call and users_can_call should both be false.
select p.oid::regprocedure as function,
       has_function_privilege('anon', p.oid, 'execute') as anon_can_call,
       has_function_privilege('authenticated', p.oid, 'execute') as users_can_call
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'get_students_by_class_code';
