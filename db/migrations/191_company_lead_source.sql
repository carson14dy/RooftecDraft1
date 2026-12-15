-- 191: the company's lead sources (owner-finish-lead-sources; docs/briefs/owner-finish-lead-sources.md).
-- Carson, 2026-12-14: build with the recommended option; he may change it later. The Owner renames, adds, retires and restores lead
-- sources in Settings > Lists; built-ins keep their keys, a retired source stays on its old leads, and every change is in the history.
--   * company_lead_source holds only changes: a row exists for a built-in the Owner renamed or retired, and for every source he added.
--     A company with no rows reads the built-in list exactly as before (LEAD_SOURCES in packages/domain). Nothing is seeded.
--   * The lead_source enum and project.lead_source stay as they are (this migration does not touch project). A project made with an added
--     source stores lead_source = 'other' and lead_source_other = the label at create, and one project_lead_source row names the key.
--   * Keys never change: a built-in key is the enum value, an added key is custom_ and 12 hex digits. Rename changes the label only.
--   * Retire hides a source from the new-lead pickers; nothing is deleted (the app role has no DELETE). Other cannot be retired.
--   * Only an active Owner/Admin writes company_lead_source (the 063 pattern); every insert and update is in audit_event.

create table company_lead_source (
  id uuid not null default gen_random_uuid() unique,   -- audit_row names the record by id
  company_id uuid not null references company (id),
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text not null check (length(label) between 1 and 60 and label = btrim(label)),
  built_in boolean not null,
  retired_at timestamptz,
  retired_by text references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_by text not null references auth_user ("id"),
  revision integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (company_id, key),
  check ((retired_at is null) = (retired_by is null)),
  check (built_in or key ~ '^custom_[0-9a-f]{12}$'),
  check (not built_in or key <> 'other' or retired_at is null)
);
create unique index company_lead_source_label on company_lead_source (company_id, lower(label));

-- A project made with an added source (the key a project reads is coalesce(this key, project.lead_source::text)).
create table project_lead_source (
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  project_id uuid not null,
  source_key text not null,
  created_at timestamptz not null default now(),
  primary key (company_id, project_id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, source_key) references company_lead_source (company_id, key)
);
create index project_lead_source_by_key on project_lead_source (company_id, source_key);

create function lead_source_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  -- The table's owner (a migration or a restore) passes; a request must be an active Owner/Admin.
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin changes the lead sources' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := coalesce(app_user_id(), new.created_by);
    new.created_at := now();
    new.revision := 1;
    new.built_in := new.key = any (enum_range(null::lead_source)::text[]);
  end if;
  if new.retired_at is not null and (tg_op = 'INSERT' or old.retired_at is null) then
    new.retired_at := now();
    new.retired_by := coalesce(app_user_id(), new.retired_by);
  elsif new.retired_at is null then
    new.retired_by := null;
  end if;
  return new;
end
$$;
revoke all on function lead_source_guard() from public;
create trigger company_lead_source_guard before insert or update on company_lead_source for each row execute function lead_source_guard();

alter table company_lead_source enable row level security;
alter table company_lead_source force row level security;
create policy tenant on company_lead_source using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
create trigger refuse_link_writes before insert or update or delete on company_lead_source for each statement execute function refuse_link_writes();
create trigger company_lead_source_revision before update on company_lead_source for each row execute function bump_revision();
create trigger company_lead_source_audit after insert or update on company_lead_source for each row execute function audit_row();
grant select, insert on company_lead_source to rooftec_app;
grant update (label, retired_at, retired_by) on company_lead_source to rooftec_app;

alter table project_lead_source enable row level security;
alter table project_lead_source force row level security;
create policy tenant on project_lead_source using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
create trigger refuse_link_writes before insert or update or delete on project_lead_source for each statement execute function refuse_link_writes();
create trigger project_lead_source_no_update before update on project_lead_source for each row execute function append_only();
create trigger project_lead_source_audit after insert or delete on project_lead_source for each row execute function audit_row();
grant select, insert on project_lead_source to rooftec_app;

-- Delete for good (074, 090): an added source's row goes with the job. The body is 090's with one statement added.
create or replace function index_purge_project(p_project uuid, p_note text) returns void
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  v_company uuid := app_company_id();
  v_deleted timestamptz;
begin
  if v_company is null or app_link_id() is not null then
    raise exception 'a purge needs a signed-in member' using errcode = 'insufficient_privilege';
  end if;
  select deleted_at into v_deleted from project where id = p_project and company_id = v_company for update;
  if not found then
    raise exception 'no such job' using errcode = 'P0002';
  end if;
  if v_deleted is null then
    raise exception 'only a deleted job is deleted for good' using errcode = '55000';
  end if;
  update project set delete_note = coalesce(p_note, delete_note) where id = p_project and company_id = v_company;
  delete from project_stage_status where company_id = v_company and project_id = p_project;
  delete from project_contact where company_id = v_company and project_id = p_project;
  delete from calendar_event where company_id = v_company and project_id = p_project;
  update booking_request set project_id = null where company_id = v_company and project_id = p_project;
  delete from project_lead_source where company_id = v_company and project_id = p_project;
  perform set_config('rooftec_purge.project', p_project::text, true);
  delete from project_step_entered where company_id = v_company and project_id = p_project;
  delete from project_lead_type where company_id = v_company and project_id = p_project;
  perform set_config('rooftec_purge.project', '', true);
  delete from project where id = p_project and company_id = v_company;
end
$$;
revoke all on function index_purge_project(uuid, text) from public;
grant execute on function index_purge_project(uuid, text) to rooftec_app;
