-- 007: measurements and sections (T11, Stage C, P03).
--
-- Rules this file sets up (docs/spec/c-asphalt.md, data-model.md, invariants.md; T11 plan D1–D4, D8):
--   * a measurement is an append-only row on the Property's structures and sections; a correction is a new row
--     naming the row it supersedes, and one chain per (section, kind) or (structure, kind) has no forks (D1, D2,
--     Dec. 10, invariants 5 and 7). project_id is provenance only;
--   * areas belong to a section; linear edges (whole inches) and counts belong to a Structure, so a shared hip or
--     valley is counted once (D4). A measured 0 is a value; a missing row is unknown (invariant 6);
--   * the label follows the method: a typed report total is entered, everything else is measured. Draft and
--     inferred values never sit on a measurement or a section pitch (R8, N18-17); they live in
--     section_draft_value, which no key or query links into pricing;
--   * the slope factor and any area computed from it are never stored (QTY-4);
--   * two Estimator grants, each only on an Estimator (permissions.md: internal costs and roof-history
--     confirmation only with an explicit permission, D8).

create type data_label as enum ('draft', 'inferred', 'measured', 'illustrative', 'entered');
create type roof_system as enum ('asphalt_shingle', 'low_slope', 'metal', 'other');
create type measurement_kind as enum ('roof_area', 'plan_area', 'eave', 'rake', 'hip', 'ridge', 'valley', 'roof_vent', 'pipe_boot');
create type measurement_method as enum ('sloped_area_on_roof', 'footprint', 'tape', 'count', 'typed_report_total');
create type footprint_edge as enum ('walls', 'drip_line');

-- ---------- membership: the Estimator's explicit permissions (D8). The audit trigger records each change. ----------
alter table membership
  add column internal_cost_grant boolean not null default false,
  add column history_confirm_grant boolean not null default false,
  add constraint internal_cost_grant_estimator_only check (not internal_cost_grant or role = 'estimator'),
  add constraint history_confirm_grant_estimator_only check (not history_confirm_grant or role = 'estimator');

-- ---------- keys the measurement foreign keys use, so a row can only name records on one Property ----------
alter table project add constraint project_company_property_id unique (company_id, property_id, id);

alter table structure
  add column idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 200),
  add constraint structure_idempotency_key unique (company_id, idempotency_key),
  add constraint structure_company_property_id unique (company_id, property_id, id);

-- ---------- roof_section: the S30 conditions and a labelled pitch ----------
alter table roof_section
  add column pitch_high_inclusive boolean,
  add column pitch_label data_label,
  add column pitch_at timestamptz,
  add column stories smallint check (stories between 1 and 10),
  add column layers smallint check (layers between 0 and 5),
  add column system roof_system,
  add column idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 200),
  add constraint roof_section_idempotency_key unique (company_id, idempotency_key),
  add constraint roof_section_company_structure_id unique (company_id, structure_id, id);

-- T6 wrote only an exact pitch, but 004's checks also allowed hand-made rows the constraints below refuse: a range
-- beside an exact pitch, a range with one end, or an end outside 0 to 24. The exact pitch (the one T6 showed) is
-- kept; a range that cannot stand becomes an unknown pitch, never a guessed one. The audit trigger keeps what each
-- row held (review F26).
update roof_section
   set pitch_low = null, pitch_high = null, pitch_source = case when pitch is null then null else pitch_source end
 where (pitch_low is not null or pitch_high is not null)
   and (pitch is not null or pitch_low is null or pitch_high is null
        or pitch_low not between 0 and 24 or pitch_high not between 0 and 24);
-- Pitches entered before T11 were typed in by hand (T6): entered, at their last change, with "entered" as the
-- source where none was given. Backfilled before the constraints below, so they hold for every existing row.
update roof_section set pitch_label = 'entered', pitch_at = updated_at, pitch_source = coalesce(nullif(trim(pitch_source), ''), 'entered')
 where pitch is not null or pitch_low is not null;
update roof_section set pitch_high_inclusive = true where pitch_low is not null or pitch_high is not null;

alter table roof_section
  -- An exact pitch or a range, never both (S28, C4).
  add constraint pitch_exact_or_range check (pitch is null or (pitch_low is null and pitch_high is null)),
  add constraint pitch_range_complete check (
    (pitch_low is null) = (pitch_high is null) and (pitch_low is null) = (pitch_high_inclusive is null)),
  add constraint pitch_range_bounds check (pitch_low is null or (pitch_low between 0 and 24 and pitch_high between 0 and 24)),
  add constraint pitch_range_nonempty check (
    pitch_low is null or pitch_low < pitch_high or (pitch_low = pitch_high and pitch_high_inclusive)),
  add constraint pitch_has_label check ((pitch is not null or pitch_low is not null) = (pitch_label is not null)),
  -- A label carries its time and source with it (data-model.md: label, source and time on every value; review F25).
  add constraint pitch_label_has_time check ((pitch_label is null) = (pitch_at is null)),
  add constraint pitch_label_has_source check (pitch_label is null or length(trim(coalesce(pitch_source, ''))) > 0),
  -- Draft and inferred pitch never sit on a section (N18-17): they stay beside it in section_draft_value.
  add constraint pitch_label_priced check (pitch_label is null or pitch_label in ('measured', 'entered'));

-- The existing revision, audit, row-level security and grants cover the new columns. Still no delete grant:
-- photo.section_id points here, so a section is excluded, never removed.

-- ---------- measurement: append-only (D1) ----------
create table measurement (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  property_id uuid not null,
  structure_id uuid not null,
  section_id uuid,                                    -- set for areas; null for edges and counts (D4)
  project_id uuid,                                    -- provenance: the Project it was taken for
  kind measurement_kind not null,
  value numeric(12, 2),                               -- sq ft for areas, whole inches for edges, whole counts; null only when retracted
  method measurement_method not null,
  label data_label not null,
  source text not null check (length(trim(source)) between 1 and 200),
  uncertainty numeric(12, 2) check (uncertainty is null or uncertainty >= 0),
  includes_waste boolean not null default false,      -- a typed report total that already includes waste (P10)
  footprint_edge footprint_edge,                      -- which line a footprint was traced along (W4)
  retracted boolean not null default false,
  supersedes_id uuid,
  reason text,
  idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 200),
  measured_at timestamptz not null,
  recorded_by text not null references auth_user ("id"),
  recorded_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, idempotency_key),
  -- One correction per row: a chain never forks (invariant 7).
  constraint measurement_no_fork unique (company_id, supersedes_id),
  foreign key (company_id, property_id, structure_id) references structure (company_id, property_id, id),
  foreign key (company_id, structure_id, section_id) references roof_section (company_id, structure_id, id),
  foreign key (company_id, property_id, project_id) references project (company_id, property_id, id),
  foreign key (company_id, supersedes_id) references measurement (company_id, id),
  constraint area_on_section check ((kind in ('roof_area', 'plan_area')) = (section_id is not null)),
  -- Roof surface resolves to 1 sq ft (QTY-1); edges are whole inches; counts are whole. A footprint keeps 2 decimals.
  constraint whole_units check (kind = 'plan_area' or value is null or value = trunc(value)),
  constraint method_fits_kind check (
    case kind
      when 'roof_area' then method in ('sloped_area_on_roof', 'typed_report_total')
      when 'plan_area' then method = 'footprint'
      when 'roof_vent' then method in ('count', 'typed_report_total')
      when 'pipe_boot' then method in ('count', 'typed_report_total')
      else method in ('tape', 'typed_report_total')
    end),
  constraint label_fits_method check (
    label = case when method = 'typed_report_total' then 'entered'::data_label else 'measured'::data_label end),
  constraint waste_only_typed check (
    not includes_waste or (method = 'typed_report_total' and kind not in ('roof_vent', 'pipe_boot'))),
  constraint edge_on_footprint check ((footprint_edge is not null) = (kind = 'plan_area' and value is not null)),
  -- A retraction makes the value unknown, never 0 (invariant 6); only a correction can retract.
  constraint retract_shape check (
    (retracted and value is null and supersedes_id is not null) or (not retracted and value is not null and value >= 0)),
  constraint correction_has_reason check (supersedes_id is null or length(trim(coalesce(reason, ''))) > 0),
  -- measurement_guard also keeps a correction from naming a row added after it, so a chain never loops (review F7).
  constraint measurement_not_self check (supersedes_id is distinct from id),
  constraint measured_not_future check (measured_at <= recorded_at + interval '5 minutes')
);

-- The first row of each chain.
create unique index measurement_section_root on measurement (company_id, section_id, kind)
  where supersedes_id is null and section_id is not null;
create unique index measurement_structure_root on measurement (company_id, structure_id, kind)
  where supersedes_id is null and section_id is null;
create index measurement_property_idx on measurement (company_id, property_id);

-- A correction stays on its chain: the same structure, section and kind as a row that already exists. A row
-- cannot supersede itself or one added after it (in the same statement or later), so every chain starts at a
-- root and never loops (review F7). recorded_at is checked against the database clock, since an insert could
-- set it, and measured_not_future compares against it (review F25).
create function measurement_guard() returns trigger
  language plpgsql
  as $$
declare
  prior measurement%rowtype;
begin
  if new.recorded_at > now() + interval '5 minutes' then
    raise exception 'a measurement cannot be recorded later than the database clock'
      using errcode = 'check_violation';
  end if;
  if new.supersedes_id is not null then
    select * into prior from measurement where company_id = new.company_id and id = new.supersedes_id;
    if not found then
      raise exception 'a correction supersedes a measurement that already exists'
        using errcode = 'foreign_key_violation';
    end if;
    if prior.structure_id <> new.structure_id or prior.section_id is distinct from new.section_id
       or prior.kind <> new.kind then
      raise exception 'a correction keeps the section or structure and the kind of the row it supersedes'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end
$$;
create trigger measurement_guard before insert on measurement for each row execute function measurement_guard();
create trigger measurement_append_only before update or delete on measurement for each row execute function append_only();
create trigger measurement_audit after insert on measurement for each row execute function audit_row();

-- ---------- section_draft_value: the T16 seam. Draft and inferred values shown beside the measured ones; ----------
-- ---------- T11 has no writer, and nothing prices from here (R8, N18-17).                                 ----------
create table section_draft_value (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  section_id uuid not null,
  kind text not null check (kind in ('roof_area', 'plan_area', 'pitch')),
  value numeric(12, 2) not null check (value >= 0),
  label data_label not null check (label in ('draft', 'inferred')),
  source text not null check (length(trim(source)) > 0),
  source_record_id uuid,
  produced_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, section_id) references roof_section (company_id, id),
  foreign key (company_id, source_record_id) references source_record (company_id, id)
);
create index section_draft_value_section_idx on section_draft_value (company_id, section_id);

create trigger section_draft_value_append_only before update or delete on section_draft_value
  for each row execute function append_only();
create trigger section_draft_value_audit after insert on section_draft_value for each row execute function audit_row();

do $$
declare t text;
begin
  foreach t in array array['measurement', 'section_draft_value'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = app_company_id()) with check (company_id = app_company_id())', t);
  end loop;
end
$$;

grant select, insert on measurement, section_draft_value to rooftec_app;
