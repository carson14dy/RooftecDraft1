-- 255: one storm import started from Settings -> Areas (A60e). A person presses "Import storms" for an area's data region; the server
-- runs the import in the background and this row says how it went: who started it, the day range, the counts and the failure line.
-- Company table under forced row-level security. A request inserts the row (an active Owner/Admin) and moves it from running to done or
-- failed with its counts; nothing else changes and nothing is deleted. One import of a region runs at a time in a company.

create table storm_import_run (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  region_key text not null references data_region (key),
  started_by text not null references auth_user ("id"),
  started_at timestamptz not null default now(),
  day_from date not null,
  day_to date not null,
  sources text[] not null,
  state text not null default 'running' check (state in ('running', 'done', 'failed')),
  reports_stored integer not null default 0 check (reports_stored >= 0),
  mesh_days integer not null default 0 check (mesh_days >= 0),
  source_days_unavailable integer not null default 0 check (source_days_unavailable >= 0),
  finished_at timestamptz,
  failure text check (failure is null or length(failure) <= 500),
  check (day_from <= day_to and day_to - day_from < 90),
  unique (company_id, id)
);
create unique index storm_import_run_one_running on storm_import_run (company_id, region_key) where state = 'running';
create index storm_import_run_recent on storm_import_run (company_id, region_key, started_at desc);

create function storm_import_run_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  -- The migration owner (restores, repairs) is not a request.
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin imports storms' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' then
    new.started_by := app_user_id();
    new.started_at := now();
    if new.state <> 'running' or new.reports_stored <> 0 or new.mesh_days <> 0 or new.source_days_unavailable <> 0 or new.finished_at is not null or new.failure is not null then
      raise exception 'an import run starts empty and running' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.id <> old.id or new.company_id <> old.company_id or new.region_key <> old.region_key or new.started_by <> old.started_by
     or new.started_at <> old.started_at or new.day_from <> old.day_from or new.day_to <> old.day_to or new.sources <> old.sources then
    raise exception 'an import run keeps its region, days and sources' using errcode = 'insufficient_privilege';
  end if;
  if old.state <> 'running' then
    raise exception 'a finished import run stays as it is' using errcode = 'insufficient_privilege';
  end if;
  new.finished_at := case when new.state = 'running' then null else now() end;
  return new;
end
$$;
create trigger storm_import_run_guard before insert or update on storm_import_run for each row execute function storm_import_run_guard();
create trigger storm_import_run_no_delete before delete on storm_import_run for each row execute function append_only();
create trigger storm_import_run_no_truncate before truncate on storm_import_run for each statement execute function append_only();
create trigger storm_import_run_audit after insert or update on storm_import_run for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on storm_import_run for each statement execute function refuse_link_writes();
revoke all on function storm_import_run_guard() from public;

alter table storm_import_run enable row level security;
alter table storm_import_run force row level security;
create policy tenant on storm_import_run using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
revoke all on storm_import_run from public;
grant select, insert, update on storm_import_run to rooftec_app;
