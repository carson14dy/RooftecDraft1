-- 076: inspection records (A30; plan row A30, docs/briefs/a30-measure-engine.md decisions 3 to 8).
-- The Measure tab's records, all per Project and all append-only (a change is a new row; the old row stays in the history):
--   inspection_answer    one checklist line's answer (six lines); a chain per (project, line)
--   inspection_finding   pre-existing damage or an access limitation; a correction or a retraction is a new row
--   hidden_condition     what the crew found under the roof (record only, no price: Q47, C14); one current per project
--   inspection_photo     a photo of the project linked to a checklist line, a finding or a hidden condition
--   project_waste        the job's order waste percent with its reason; the latest row is the current one
-- The role rules are repeated here, behind the routes (the API and the database say the same, as 037 and 042 do):
--   answers and findings: Owner/Admin, Sales, Project manager, General contractor (the roles a measurement write accepts in the database: his default
--     Measure level is Read, so authorize() refuses him unless the Owner stores Full on Measure for him); and refused once the project has an accepted quote version (RT409)
--   hidden condition: Owner/Admin, or the General contractor assigned to the job
--   inspection photo: Owner/Admin, Sales, Project manager, or the General contractor assigned to the job (042 gc_assigned_guard)
--   waste: Owner/Admin, or the General contractor under the "count" rule of his Materials writes (042 gc_job_scope_guard)
-- Photos, hidden conditions and waste stay writable after acceptance (they happen during the work and the ordering).
-- A finding and a waste row (which have no natural chain to stop a repeat) take an optional idempotency key, as a measurement does: the same
-- key with the same content replays the stored row.
-- A missing waste, answer or section value is unknown, never zero (invariant 6): nothing here defaults to 0.

-- ---------- the lock ----------
create function inspection_locked(p_company uuid, p_project uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$
    select exists (select 1 from estimate_version v where v.company_id = p_company and v.project_id = p_project and v.state = 'accepted')
  $$;
revoke all on function inspection_locked(uuid, uuid) from public;
grant execute on function inspection_locked(uuid, uuid) to rooftec_app;

-- ---------- inspection_answer ----------
create table inspection_answer (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  line text not null check (line in ('layers', 'decking', 'ventilation', 'flashing', 'gutters', 'access')),
  answer text not null check (answer in ('ok', 'issue', 'not_inspected')),
  note text check (note is null or length(trim(note)) between 1 and 1000),
  supersedes_id uuid,
  created_by text not null default app_user_id() references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, supersedes_id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, supersedes_id) references inspection_answer (company_id, id),
  constraint inspection_answer_not_self check (supersedes_id is distinct from id)
);
-- One chain per (project, line): a single root, and a row is superseded at most once (no fork).
create unique index inspection_answer_root on inspection_answer (company_id, project_id, line) where supersedes_id is null;
create index inspection_answer_project_idx on inspection_answer (company_id, project_id);

create function inspection_answer_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  prior inspection_answer%rowtype;
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin', 'estimator', 'project_manager', 'general_contractor']::member_role[]) then
      raise exception 'only an active Owner/Admin, Sales, Project manager or General contractor records an inspection answer' using errcode = 'insufficient_privilege';
    end if;
    new.created_by := app_user_id();
    new.created_at := now();
  end if;
  if inspection_locked(new.company_id, new.project_id) then
    raise exception 'locked_after_acceptance: this job has an accepted quote version; its inspection checklist no longer changes' using errcode = 'RT409';
  end if;
  if new.supersedes_id is not null then
    select * into prior from inspection_answer x where x.company_id = new.company_id and x.id = new.supersedes_id;
    if not found then
      raise exception 'a correction supersedes an answer that already exists' using errcode = 'foreign_key_violation';
    end if;
    if prior.project_id <> new.project_id or prior.line <> new.line then
      raise exception 'a correction keeps the project and the line of the answer it supersedes' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end
$$;
revoke all on function inspection_answer_guard() from public;

-- ---------- inspection_finding ----------
create table inspection_finding (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  kind text not null check (kind in ('pre_existing_damage', 'access_limitation')),
  note text not null check (length(trim(note)) between 1 and 1000),
  retracted boolean not null default false,
  supersedes_id uuid,
  idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 200),
  created_by text not null default app_user_id() references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, supersedes_id),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, supersedes_id) references inspection_finding (company_id, id),
  constraint inspection_finding_not_self check (supersedes_id is distinct from id),
  -- A retraction is a new row that names the finding it withdraws.
  constraint inspection_finding_retract_shape check (not retracted or supersedes_id is not null)
);
create index inspection_finding_project_idx on inspection_finding (company_id, project_id);

create function inspection_finding_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  prior inspection_finding%rowtype;
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin', 'estimator', 'project_manager', 'general_contractor']::member_role[]) then
      raise exception 'only an active Owner/Admin, Sales, Project manager or General contractor records an inspection finding' using errcode = 'insufficient_privilege';
    end if;
    new.created_by := app_user_id();
    new.created_at := now();
  end if;
  if inspection_locked(new.company_id, new.project_id) then
    raise exception 'locked_after_acceptance: this job has an accepted quote version; its inspection findings no longer change' using errcode = 'RT409';
  end if;
  if new.supersedes_id is not null then
    select * into prior from inspection_finding x where x.company_id = new.company_id and x.id = new.supersedes_id;
    if not found then
      raise exception 'a correction supersedes a finding that already exists' using errcode = 'foreign_key_violation';
    end if;
    if prior.project_id <> new.project_id then
      raise exception 'a correction stays on the project of the finding it supersedes' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end
$$;
revoke all on function inspection_finding_guard() from public;

-- ---------- hidden_condition ----------
create table hidden_condition (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  what text not null check (what in ('soft_decking', 'extra_layer', 'other')),
  section_id uuid,                                           -- null = the whole roof
  sheets integer check (sheets is null or sheets >= 0),      -- null = not counted (unknown, never 0)
  note text check (note is null or length(trim(note)) between 1 and 1000),
  supersedes_id uuid,
  created_by text not null default app_user_id() references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, supersedes_id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, section_id) references roof_section (company_id, id),
  foreign key (company_id, supersedes_id) references hidden_condition (company_id, id),
  constraint hidden_condition_not_self check (supersedes_id is distinct from id)
);
-- One current report per job: a single root per project, and a report is superseded at most once.
create unique index hidden_condition_root on hidden_condition (company_id, project_id) where supersedes_id is null;

create function hidden_condition_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  prior hidden_condition%rowtype;
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not (is_active_member(new.company_id, array['owner_admin']::member_role[]) or gc_assigned_member(new.company_id, new.project_id)) then
      raise exception 'only an active Owner/Admin, or the General contractor assigned to the job, reports a hidden condition' using errcode = 'insufficient_privilege';
    end if;
    new.created_by := app_user_id();
    new.created_at := now();
  end if;
  if new.section_id is not null and not exists (
       select 1 from project p
         join structure st on st.company_id = p.company_id and st.property_id = p.property_id
         join roof_section s on s.company_id = st.company_id and s.structure_id = st.id
        where p.company_id = new.company_id and p.id = new.project_id and s.id = new.section_id) then
    raise exception 'a hidden condition names a section of the job''s own roof' using errcode = 'check_violation';
  end if;
  if new.supersedes_id is not null then
    select * into prior from hidden_condition x where x.company_id = new.company_id and x.id = new.supersedes_id;
    if not found then
      raise exception 'a new report supersedes a report that already exists' using errcode = 'foreign_key_violation';
    end if;
    if prior.project_id <> new.project_id then
      raise exception 'a new report stays on the project of the report it supersedes' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end
$$;
revoke all on function hidden_condition_guard() from public;

-- ---------- inspection_photo: a photo linked to a line, a finding or a hidden condition ----------
create table inspection_photo (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  photo_id uuid not null,
  line text check (line in ('layers', 'decking', 'ventilation', 'flashing', 'gutters', 'access')),
  finding_id uuid,
  hidden_condition_id uuid,
  created_by text not null default app_user_id() references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, photo_id) references photo (company_id, id),
  foreign key (company_id, finding_id) references inspection_finding (company_id, id),
  foreign key (company_id, hidden_condition_id) references hidden_condition (company_id, id),
  constraint inspection_photo_one_target check (
    (line is not null)::int + (finding_id is not null)::int + (hidden_condition_id is not null)::int = 1)
);
create index inspection_photo_project_idx on inspection_photo (company_id, project_id);
create index inspection_photo_hidden_idx on inspection_photo (company_id, hidden_condition_id) where hidden_condition_id is not null;
create unique index inspection_photo_line_once on inspection_photo (company_id, project_id, photo_id, line) where line is not null;
create unique index inspection_photo_finding_once on inspection_photo (company_id, photo_id, finding_id) where finding_id is not null;
create unique index inspection_photo_hidden_once on inspection_photo (company_id, photo_id, hidden_condition_id) where hidden_condition_id is not null;

create function inspection_photo_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not (is_active_member(new.company_id, array['owner_admin', 'estimator', 'project_manager']::member_role[])
            or gc_member(new.company_id) is not null) then
      raise exception 'only an active Owner/Admin, Sales, Project manager or General contractor links an inspection photo' using errcode = 'insufficient_privilege';
    end if;
    new.created_by := app_user_id();
    new.created_at := now();
  end if;
  if not exists (select 1 from photo p where p.company_id = new.company_id and p.id = new.photo_id and p.project_id = new.project_id) then
    raise exception 'an inspection photo is a photo of the same project' using errcode = 'check_violation';
  end if;
  if new.finding_id is not null and not exists (
       select 1 from inspection_finding f where f.company_id = new.company_id and f.id = new.finding_id and f.project_id = new.project_id) then
    raise exception 'an inspection photo names a finding of the same project' using errcode = 'check_violation';
  end if;
  if new.hidden_condition_id is not null and not exists (
       select 1 from hidden_condition h where h.company_id = new.company_id and h.id = new.hidden_condition_id and h.project_id = new.project_id) then
    raise exception 'an inspection photo names a hidden condition of the same project' using errcode = 'check_violation';
  end if;
  return new;
end
$$;
revoke all on function inspection_photo_guard() from public;

-- A hidden condition is reported with at least one photo, written in the same transaction (checked at commit).
create function hidden_condition_photo_check() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not exists (select 1 from inspection_photo i where i.company_id = new.company_id and i.hidden_condition_id = new.id) then
    raise exception 'hidden_photo_missing: a hidden condition is reported with at least one photo of the job' using errcode = 'RT409';
  end if;
  return null;
end
$$;
revoke all on function hidden_condition_photo_check() from public;

-- ---------- project_waste: the order waste for a job, append-only; the latest row is the current one ----------
create table project_waste (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  percent numeric(5, 2) not null check (percent >= 0 and percent <= 100),
  reason text not null check (length(trim(reason)) between 1 and 500),
  idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 200),
  created_by text not null default app_user_id() references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id)
);
create index project_waste_project_idx on project_waste (company_id, project_id, created_at desc);

create function project_waste_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin', 'general_contractor']::member_role[]) then
      raise exception 'only an active Owner/Admin or General contractor sets the order waste' using errcode = 'insufficient_privilege';
    end if;
    new.created_by := app_user_id();
    new.created_at := now();
  end if;
  return new;
end
$$;
revoke all on function project_waste_guard() from public;

-- ---------- triggers, row-level security, grants ----------
do $$
declare t text;
begin
  foreach t in array array['inspection_answer', 'inspection_finding', 'hidden_condition', 'inspection_photo', 'project_waste'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
    execute format('grant select, insert on %I to rooftec_app', t);
    execute format('create trigger %I before insert on %I for each row execute function %I()', t || '_guard', t, t || '_guard');
    execute format('create trigger %I before update or delete on %I for each row execute function append_only()', t || '_append_only', t);
    execute format('create trigger %I before truncate on %I for each statement execute function append_only()', t || '_no_truncate', t);
    execute format('create trigger %I after insert on %I for each row execute function audit_row()', t || '_audit', t);
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t);
  end loop;
end
$$;

-- A hidden condition's photo is checked when the transaction commits.
create constraint trigger hidden_condition_photo_check after insert on hidden_condition deferrable initially deferred
  for each row execute function hidden_condition_photo_check();

-- 042's job-scope rules: a General contractor links a photo only on a job assigned to him; his order waste follows the "count" rule.
create trigger a15_gc_assigned before insert on inspection_photo for each row execute function gc_assigned_guard();
create trigger a15_gc_job_scope before insert on project_waste for each row execute function gc_job_scope_guard();

-- ---------- completion_record_guard: the inspection stage is not a required closeout stage (decision 4) ----------
-- Rewritten in place from its live definition (032, then 037's role change, which a copy of 032 would undo): the required-stage
-- loop skips 'inspection'. The function keeps its owner, grants and revokes.
do $$
declare
  def text := pg_get_functiondef('completion_record_guard()'::regprocedure);
  pat constant text := 'foreach s in array enum_range(null::photo_stage) loop';
begin
  if (length(def) - length(replace(def, pat, ''))) / length(pat) <> 1 then
    raise exception '076: completion_record_guard names the stage loop in a number of places other than 1';
  end if;
  execute replace(def, pat, pat || E'\n      if s = ''inspection'' then continue; end if;');
end
$$;
