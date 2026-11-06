-- 004: property detail for T6: structures and roof sections, roof history, and the geocoder rule (F1).
--
-- F1 (needs Carson's decision; built as written): the City address-point locator goes first and the Census
-- Geocoder is the fallback. The Census point is stored as a draft. The City point's coordinates stay a display
-- value until the City answers (W10, G14): only its source id and time are stored here, never its coordinates.
-- A manual pin is an entered value. An approximate point never shows as a verified roof or parcel match (A23).

create type location_label as enum ('entered', 'draft');
create type structure_kind as enum ('house', 'detached_garage', 'other');

alter table property
  add column location_label location_label,
  add column city_source_id text,                    -- the City locator's MatchID; no coordinates
  add column city_source_at timestamptz,
  add constraint location_has_label check ((location is null) = (location_label is null)),
  add constraint pin_is_entered check (location_source <> 'manual_pin' or location_label = 'entered'),
  add constraint census_is_draft check (location_source <> 'census_geocoder' or location_label = 'draft'),
  -- the City's coordinates are never stored (W10, G14)
  add constraint no_city_coordinates check (location_source <> 'city_locator' or location is null);

update property set location_label = case location_source when 'census_geocoder' then 'draft'::location_label else 'entered'::location_label end
  where location is not null;

-- A detached garage is another Structure (S30, QTY-7).
create table structure (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  property_id uuid not null,
  name text not null check (length(trim(name)) > 0),
  kind structure_kind not null default 'house',
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, property_id) references property (company_id, id)
);

-- A RoofSection: contiguous planes on one Structure sharing pitch, stories, layers and system (S30).
-- Pitch is rise per 12, nullable, with its range and source (S28, QTY-4); measurements arrive in T11.
create table roof_section (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  structure_id uuid not null,
  name text not null check (length(trim(name)) > 0),
  pitch numeric(5, 2) check (pitch is null or pitch between 0 and 24),
  pitch_low numeric(5, 2),
  pitch_high numeric(5, 2),
  pitch_source text,
  eave_overhang_in numeric(5, 1),                    -- W4, inches
  excluded_from_scope boolean not null default false,
  exclusion_reason text,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, structure_id) references structure (company_id, id),
  constraint excluded_has_reason check (not excluded_from_scope or length(trim(coalesce(exclusion_reason, ''))) > 0),
  constraint pitch_range_ordered check (pitch_low is null or pitch_high is null or pitch_low <= pitch_high)
);

-- Roof history (Dec. 9): contractor-entered. A conflict keeps every source and the reviewer's selection.
create table roof_history_entry (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  property_id uuid not null,
  year text not null check (year ~ '^[0-9]{4}$'),
  work text not null check (length(trim(work)) > 0),
  detail text,
  selected_source_id uuid,
  selected_by text references auth_user ("id"),
  selected_at timestamptz,
  selection_reason text,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, property_id) references property (company_id, id),
  constraint selection_complete check (
    (selected_source_id is null and selected_by is null and selected_at is null)
    or (selected_source_id is not null and selected_by is not null and selected_at is not null
        and length(trim(coalesce(selection_reason, ''))) > 0))
);

create table roof_history_source (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  entry_id uuid not null,
  kind text not null check (length(trim(kind)) > 0),     -- homeowner statement, inspection, invoice, permit...
  given_by text not null check (length(trim(given_by)) > 0),
  claim text,
  evidence text,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, entry_id) references roof_history_entry (company_id, id)
);
alter table roof_history_entry
  add foreign key (company_id, selected_source_id) references roof_history_source (company_id, id);

-- Sources are kept: never edited or deleted (Dec. 9).
create trigger roof_history_source_append_only before update or delete on roof_history_source for each row execute function append_only();

create trigger structure_revision before update on structure for each row execute function bump_revision();
create trigger roof_section_revision before update on roof_section for each row execute function bump_revision();
create trigger roof_history_entry_revision before update on roof_history_entry for each row execute function bump_revision();

create trigger structure_audit after insert or update or delete on structure for each row execute function audit_row();
create trigger roof_section_audit after insert or update or delete on roof_section for each row execute function audit_row();
create trigger roof_history_entry_audit after insert or update or delete on roof_history_entry for each row execute function audit_row();
create trigger roof_history_source_audit after insert on roof_history_source for each row execute function audit_row();

do $$
declare t text;
begin
  foreach t in array array['structure', 'roof_section', 'roof_history_entry', 'roof_history_source'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = app_company_id()) with check (company_id = app_company_id())', t);
  end loop;
end
$$;

grant select, insert, update on structure, roof_section, roof_history_entry to rooftec_app;
grant select, insert on roof_history_source to rooftec_app;
