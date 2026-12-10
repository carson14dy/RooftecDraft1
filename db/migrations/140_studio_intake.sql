-- 140: Roof Layer Studio intake, draft 1 (docs/briefs/studio-intake-draft1.md; Carson, 2026-12-10).
-- A studio project file (<slug>.rooftec.json) is kept unchanged as a blob, and its numbers arrive here as DRAFT lines. Four tables, all
-- append-only (a change is a new row; nothing is updated or deleted), all under company row-level security, all audited:
--   studio_import               one saved file on one job: where the blob is, its SHA-256 and the studio's own name, version and saved time.
--                               The same bytes on the same job are the same row (unique company, project, sha256): loading a file twice
--                               gives the same set back, a changed file makes a new set.
--   studio_import_line          one draft number from the file (roof area, an edge length, waste, pitch). value null = unknown, never 0
--                               (invariant 6): the studio writes 0 for a line it has not measured, so a 0 becomes unknown and studio_zero
--                               remembers that the file said 0. label is draft, or illustrative when the house was a sample (preset) house.
--   studio_import_confirmation  who confirmed a line, and when, and the measurement row it wrote. A line is confirmed at most once.
--   studio_import_estimate      the studio's own retail price totals per store: an internal reference only (Rooftec prices from its own
--                               pricebook). The base table is not readable by the app role; the view studio_import_estimate_visible
--                               returns rows only to a member who holds cost.read.
-- Why a separate table for the drafts: a draft or illustrative value never sits in measurement (007 label_fits_method; R8, invariant 3).
-- Nothing prices from studio_import_line; a line reaches a quote only after a person confirms it, which writes a real measurement row
-- (method typed_report_total, label entered). A confirmed value stays in measurement; these rows keep the who, when and where from.
-- The file's address, coordinates, selections, product names and item prices stay in the blob and are not copied into any row here.

-- ---------- studio_import ----------
-- At most 20 notes of 1 to 300 characters each (a check cannot hold a subquery, so the test is a function).
create function studio_notes_ok(p_notes text[]) returns boolean
  language sql immutable set search_path = public, pg_temp
  as $$
    select cardinality(p_notes) <= 20 and not exists (select 1 from unnest(p_notes) n where n is null or length(n) not between 1 and 300)
  $$;
create table studio_import (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  property_id uuid not null,
  blob_key text not null check (length(blob_key) between 1 and 300),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size integer not null check (byte_size > 0),
  file_name text not null check (length(file_name) between 1 and 200),
  studio_format text not null check (studio_format in ('rooftec-studio-project', 'property-model-pipeline-detail')),
  studio_version integer not null,
  studio_name text not null check (length(studio_name) <= 200),
  studio_saved_at timestamptz,                               -- null when the file carries no saved time
  house_source text not null check (house_source in ('preset', 'glb', 'unknown')),
  studio_tier text not null check (length(studio_tier) between 1 and 60),  -- the measure tier ("field-confirmed") or "desk"
  notes text[] not null default '{}',                         -- the pipeline file's sources and caveats, kept as the set's notes
  imported_by text not null default app_user_id() references auth_user ("id"),
  imported_at timestamptz not null default now(),
  -- A28's model file (migration 100) that was live on the job when the studio file was saved, or null: the import links to it
  -- rather than storing the model again (the brief). The server sets it from the job's own live row.
  model_file_id uuid,
  unique (company_id, id),
  unique (company_id, project_id, sha256),
  foreign key (company_id, model_file_id) references job_model_file (company_id, id),
  foreign key (company_id, property_id, project_id) references project (company_id, property_id, id),
  constraint studio_import_notes_shape check (
    studio_notes_ok(notes))
);
create index studio_import_project_idx on studio_import (company_id, project_id, imported_at desc);

create function studio_import_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin imports a Roof Layer Studio file' using errcode = 'insufficient_privilege';
    end if;
    new.imported_by := app_user_id();
    new.imported_at := now();
  end if;
  return new;
end
$$;
revoke all on function studio_import_guard() from public;

-- ---------- studio_import_line ----------
create table studio_import_line (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  import_id uuid not null,
  seq smallint not null check (seq >= 0),
  kind text not null check (kind in ('roof_area', 'eave', 'rake', 'ridge', 'hip', 'valley', 'step_flashing', 'headwall', 'drip_edge', 'waste_pct', 'pitch')),
  value numeric(12, 2),                                      -- sq ft, whole inches, percent or x/12; null = unknown (never 0)
  uncertainty numeric(12, 2) check (uncertainty is null or uncertainty >= 0),  -- the model's sigma in the line's own unit; null = none given
  studio_value numeric(14, 2),                               -- what the file said, in the studio's own unit, kept for the preview
  unit text not null check (unit in ('sq_ft', 'in', 'pct', 'in12')),
  label data_label not null check (label in ('draft', 'illustrative')),
  studio_zero boolean not null default false,                -- the file said 0: unknown, but a person may confirm it as 0 on purpose
  note text check (note is null or length(trim(note)) between 1 and 500),
  unique (company_id, id),
  unique (import_id, kind),
  foreign key (company_id, import_id) references studio_import (company_id, id),
  -- A known value is above 0 (an area or edge of 0 is unknown, never 0). Waste and pitch are reference-only, and 0% waste or a flat 0/12 pitch is a real reading.
  constraint studio_import_line_value_known_or_unknown check (value is null or value > 0 or (value = 0 and kind in ('waste_pct', 'pitch'))),
  constraint studio_import_line_zero_is_unknown check (not studio_zero or value is null),
  constraint studio_import_line_unit_fits_kind check (
    unit = case kind when 'roof_area' then 'sq_ft' when 'waste_pct' then 'pct' when 'pitch' then 'in12' else 'in' end)
);
create index studio_import_line_import_idx on studio_import_line (company_id, import_id, seq);

create function studio_import_line_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin imports a Roof Layer Studio file' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end
$$;
revoke all on function studio_import_line_guard() from public;

-- ---------- studio_import_confirmation ----------
create table studio_import_confirmation (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  line_id uuid not null unique,                              -- a line is confirmed at most once
  measurement_id uuid not null,
  as_zero boolean not null default false,                    -- the person confirmed an unmeasured (0) line as 0, on purpose
  confirmed_by text not null default app_user_id() references auth_user ("id"),
  confirmed_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, line_id) references studio_import_line (company_id, id),
  foreign key (company_id, measurement_id) references measurement (company_id, id)
);
create index studio_import_confirmation_measurement_idx on studio_import_confirmation (company_id, measurement_id);

create function studio_import_confirmation_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  l studio_import_line%rowtype;
  i studio_import%rowtype;
  m measurement%rowtype;
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin', 'estimator', 'project_manager', 'general_contractor']::member_role[]) then
      raise exception 'only an active Owner/Admin, Sales, Project manager or General contractor confirms a studio line' using errcode = 'insufficient_privilege';
    end if;
    new.confirmed_by := app_user_id();
    new.confirmed_at := now();
  end if;
  select * into l from studio_import_line x where x.company_id = new.company_id and x.id = new.line_id;
  select * into i from studio_import x where x.company_id = new.company_id and x.id = l.import_id;
  select * into m from measurement x where x.company_id = new.company_id and x.id = new.measurement_id;
  if l.label <> 'draft' or l.kind not in ('roof_area', 'eave', 'rake', 'ridge', 'hip', 'valley') then
    raise exception 'only a draft area or edge line of a studio file is confirmed into a measurement' using errcode = 'check_violation';
  end if;
  if l.id is null or i.id is null or m.id is null then
    raise exception 'the confirmation names a line, its import and a measurement that must all exist' using errcode = 'check_violation';
  end if;
  if l.value is null and not (new.as_zero and l.studio_zero) then
    raise exception 'an unknown studio line is not confirmed (only a line the file wrote as 0 is, on purpose, as zero)' using errcode = 'check_violation';
  end if;
  if new.as_zero and not (l.studio_zero and l.value is null) then
    raise exception 'as_zero is for a line the file wrote as 0' using errcode = 'check_violation';
  end if;
  if m.value = 0 and not new.as_zero then
    raise exception 'a measurement of 0 is confirmed only on purpose, as zero' using errcode = 'check_violation';
  end if;
  if m.method::text <> 'typed_report_total' or m.label::text <> 'entered' then
    raise exception 'a confirmed studio line is a typed report total, label entered' using errcode = 'check_violation';
  end if;
  if m.property_id is distinct from i.property_id or m.project_id is distinct from i.project_id then
    raise exception 'the measurement carries the line''s kind and value on the same job' using errcode = 'check_violation';
  end if;
  if m.uncertainty is distinct from l.uncertainty then
    raise exception 'the measurement carries the line''s uncertainty' using errcode = 'check_violation';
  end if;
  if m.kind::text <> l.kind or m.value is distinct from coalesce(l.value, 0) or m.retracted or m.project_id is distinct from i.project_id then
    raise exception 'the measurement carries the line''s kind and value on the same job' using errcode = 'check_violation';
  end if;
  return new;
end
$$;
revoke all on function studio_import_confirmation_guard() from public;

-- ---------- studio_import_estimate (internal reference; cost.read only) ----------
create table studio_import_estimate (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  import_id uuid not null,
  store text not null check (length(store) between 1 and 100),   -- the studio's own store id, kept as an opaque string
  amount_cents bigint check (amount_cents is null or amount_cents >= 0),  -- null = unknown (never 0)
  status text,
  saved_on date,
  unique (company_id, id),
  foreign key (company_id, import_id) references studio_import (company_id, id)
);
create index studio_import_estimate_import_idx on studio_import_estimate (company_id, import_id);

create function studio_import_estimate_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin imports a Roof Layer Studio file' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end
$$;
revoke all on function studio_import_estimate_guard() from public;

-- cost.read in the database (server/authorize.ts): the Owner or an Admin always; Sales and the Project manager only with "Sees internal costs"
-- (membership.internal_cost_grant). The General contractor and Crew never: his supplier-price rights (055 can_read_supplier_prices) are a
-- narrower thing than cost.read, and a studio's retail totals are not his. No acting member sees nothing.
create function can_read_studio_estimate(p_company uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$
    select is_active_member(p_company, array['owner_admin']::member_role[])
        or (is_active_member(p_company, array['estimator', 'project_manager']::member_role[]) and exists (
              select 1 from membership m where m.company_id = p_company and m.user_id = app_user_id() and m.revoked_at is null and m.internal_cost_grant))
  $$;
grant execute on function can_read_studio_estimate(uuid) to rooftec_app;

-- Owner's rights (no security_invoker): the base table is closed to rooftec_app, so the view filters by the acting company itself (055).
create view studio_import_estimate_visible as
  select e.id, e.company_id, e.import_id, e.store, e.amount_cents, e.status, e.saved_on
    from studio_import_estimate e
   where e.company_id = (select app_company_id())
     and can_read_studio_estimate(e.company_id);

-- ---------- triggers, row-level security, grants ----------
do $$
declare t text;
begin
  foreach t in array array['studio_import', 'studio_import_line', 'studio_import_confirmation', 'studio_import_estimate'] loop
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

-- The studio's retail totals are read only through the view above (cost.read); the app role may insert but never select the base table.
revoke select on studio_import_estimate from rooftec_app;
grant select on studio_import_estimate_visible to rooftec_app;
