-- 362: "Other" may be retired (Carson, 2026-12-16: "Nothing for the owner should be blocked"). The check in 191 that kept the built-in
-- "other" from ever being retired is dropped; the screen and the route warn first (Settings > Lists: acknowledge, then it goes through).
-- The check has no name of its own, so it is found by what it says.
do $$
declare k text;
begin
  for k in
    select c.conname from pg_constraint c
     where c.conrelid = 'company_lead_source'::regclass and c.contype = 'c'
       and pg_get_constraintdef(c.oid) like '%''other''%' and pg_get_constraintdef(c.oid) like '%retired_at IS NULL%'
  loop
    execute format('alter table company_lead_source drop constraint %I', k);
  end loop;
end
$$;
