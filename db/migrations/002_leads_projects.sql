-- 002: leads and projects (T7), with appointments and encounter outcomes (CG1) and lead sources (LP1).
--
-- Rules (b1-slice.md, data-model.md, invariants.md):
--   * a lead is a stage-1 Project; New lead and + Project are one create-or-open action;
--   * a create carries an idempotency key, so a double tap, retry or second tab makes one Project (invariant 4);
--   * one open Project per Property and work type, unless it is an explicit repeat job (DUP-1);
--   * every open Project has an accountable person, a next action and a due date (A18);
--   * a lead source is required at create, from a fixed list plus "other" (N18-2, LP1);
--   * appointment states and encounter outcomes are separate records (CG1);
--   * moving a stage never creates a Project or any evidence (CG1, invariant 10);
--   * every table follows 001: company_id, forced row-level security, audit rows, company-scoped foreign keys.
--
-- Value lists marked PROPOSED wait for Carson's decision (data-model.md open items 1, 2 and 5); a migration
-- changes them when he decides.

-- ---------- value lists ----------
-- PROPOSED beyond LP1's two values and "other".
create type lead_source as enum (
  'phone_call', 'website_form', 'referral', 'yard_sign', 'repeat_customer',
  'neighbor_of_rooftec_job',   -- LP1
  'city_permit_record',        -- LP1: Carson looks the permit up himself; the app stores only what he types
  'other'
);
-- PROPOSED (open item 5).
create type work_type as enum ('replacement', 'repair', 'emergency_tarp', 'other');
create type project_status as enum ('open', 'retired');
-- Stage-1 action classes (A18/S13).
create type lead_class as enum ('active', 'unverified', 'verified', 'dead');
-- PROPOSED retirement reasons (S44).
create type retirement_reason as enum ('lost_to_competitor', 'not_interested', 'no_response', 'duplicate', 'out_of_area', 'insurance_denied', 'completed', 'other');
create type stage_state as enum ('not_started', 'in_progress', 'held', 'done');
create type contact_kind as enum ('phone', 'email');
create type project_role as enum ('owner', 'signer', 'payer', 'other');
create type appointment_state as enum ('proposed', 'confirmed', 'cancelled');
create type encounter_kind as enum ('opt_out', 'lost', 'duplicate');
create type call_outcome as enum ('answered', 'no_answer', 'left_message', 'wrong_number', 'call_back_requested');
create type location_source as enum ('manual_pin', 'city_locator', 'census_geocoder', 'none');

-- ---------- the eight stage names: PROPOSED, company data so Carson can rename them (open item 1) ----------
create table stage_definition (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  key text not null check (key ~ '^[a-z_]+$'),
  label text not null,
  position smallint not null check (position between 1 and 8),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, key),
  unique (company_id, position)
);

-- Each company starts with the proposed eight.
create function seed_company_stages() returns trigger
  language plpgsql
  as $$
begin
  insert into stage_definition (company_id, key, label, position) values
    (new.id, 'lead', 'Lead', 1), (new.id, 'inspection', 'Inspection', 2), (new.id, 'quote', 'Quote', 3),
    (new.id, 'agreement', 'Agreement', 4), (new.id, 'materials', 'Materials', 5), (new.id, 'install', 'Install', 6),
    (new.id, 'closeout', 'Closeout', 7), (new.id, 'paid', 'Paid', 8);
  return null;
end
$$;
create trigger company_seed_stages after insert on company for each row execute function seed_company_stages();
insert into stage_definition (company_id, key, label, position)
  select c.id, s.key, s.label, s.position
  from company c cross join (values ('lead', 'Lead', 1), ('inspection', 'Inspection', 2), ('quote', 'Quote', 3),
    ('agreement', 'Agreement', 4), ('materials', 'Materials', 5), ('install', 'Install', 6),
    ('closeout', 'Closeout', 7), ('paid', 'Paid', 8)) as s (key, label, position);

-- ---------- property: identity before address (A9, A23); T6 adds structures, sections and the map ----------
create table property (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  address_line text,
  unit text,
  city text,
  state text,
  postal_code text,
  normalized_address text,                                   -- set by the app for duplicate matching
  normalized_unit text,
  location geography (point, 4326),
  location_source location_source not null default 'none',
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  retain_until date,
  unique (company_id, id),
  constraint property_has_identity check (normalized_address is not null or location is not null)
);
-- The same address and unit is the same property: a create opens it instead of making a second one.
create unique index property_address_unique on property (company_id, normalized_address, coalesce(normalized_unit, ''))
  where normalized_address is not null;
create index property_location_idx on property using gist (location);

-- ---------- people, with per-channel consent (G9) ----------
create table contact (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  name text not null check (length(trim(name)) > 0),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  retain_until date,
  unique (company_id, id)
);

create table contact_point (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  contact_id uuid not null,
  kind contact_kind not null,
  value text not null,
  normalized text not null,                                  -- digits for a phone, lower case for an email
  consent_call boolean not null default false,
  consent_text boolean not null default false,
  consent_email boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, contact_id) references contact (company_id, id)
);
create index contact_point_match_idx on contact_point (company_id, kind, normalized);

-- ---------- project: one record per job (Dec. 19) ----------
create table project (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  property_id uuid not null,
  work_type work_type not null,
  repeat_of uuid,                                            -- an explicit repeat job of an earlier Project
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  lead_source lead_source not null,
  lead_source_other text,
  status project_status not null default 'open',
  lead_class lead_class not null default 'unverified',
  lead_class_reason text,
  accountable_user_id text not null references auth_user ("id"),
  next_action text not null check (length(trim(next_action)) > 0),
  next_action_due date not null,
  inquiry_received_at timestamptz not null default now(),   -- W1 timer
  first_contact_at timestamptz,                              -- W1 timer
  retirement_reason retirement_reason,
  retired_at timestamptz,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  retain_until date,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, property_id) references property (company_id, id),
  foreign key (company_id, repeat_of) references project (company_id, id),
  constraint other_source_named check (lead_source <> 'other' or length(trim(coalesce(lead_source_other, ''))) > 0),
  constraint retired_has_reason check ((status = 'retired') = (retirement_reason is not null and retired_at is not null)),
  constraint dead_has_reason check (lead_class <> 'dead' or length(trim(coalesce(lead_class_reason, ''))) > 0)
);
-- DUP-1: one open Project per Property and work type, unless it is an explicit repeat job.
create unique index project_one_open_per_work_type on project (company_id, property_id, work_type)
  where status = 'open' and repeat_of is null;

create table project_contact (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  contact_id uuid not null,
  role project_role not null,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, project_id, contact_id, role),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, contact_id) references contact (company_id, id)
);

-- Eight independent stage statuses per Project. A status is never evidence (invariant 10).
create table project_stage_status (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  stage_key text not null,
  state stage_state not null default 'not_started',
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, project_id, stage_key),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, stage_key) references stage_definition (company_id, key) on update cascade
);

-- ---------- calls, appointments and encounter outcomes (A18, CG1) ----------
create table call_activity (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  at timestamptz not null default now(),
  by_user_id text not null references auth_user ("id"),
  outcome call_outcome not null,
  note text,
  unique (company_id, id),
  foreign key (company_id, project_id) references project (company_id, id)
);

create table appointment (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  state appointment_state not null default 'proposed',
  rescheduled_from uuid,                                     -- the appointment this one replaces
  cancel_reason text,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, rescheduled_from) references appointment (company_id, id),
  constraint ends_after_start check (ends_at is null or ends_at > starts_at),
  constraint cancelled_has_reason check (state <> 'cancelled' or length(trim(coalesce(cancel_reason, ''))) > 0)
);

create table encounter_outcome (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  appointment_id uuid,
  kind encounter_kind not null,
  note text,
  at timestamptz not null default now(),
  by_user_id text not null references auth_user ("id"),
  unique (company_id, id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, appointment_id) references appointment (company_id, id)
);

-- Call activity and encounter outcomes are logs: append-only.
create trigger call_activity_append_only before update or delete on call_activity for each row execute function append_only();
create trigger encounter_outcome_append_only before update or delete on encounter_outcome for each row execute function append_only();

-- ---------- revisions, audit and row-level security, as in 001 ----------
create trigger stage_definition_revision before update on stage_definition for each row execute function bump_revision();
create trigger property_revision before update on property for each row execute function bump_revision();
create trigger contact_revision before update on contact for each row execute function bump_revision();
create trigger contact_point_revision before update on contact_point for each row execute function bump_revision();
create trigger project_revision before update on project for each row execute function bump_revision();
create trigger project_stage_status_revision before update on project_stage_status for each row execute function bump_revision();
create trigger appointment_revision before update on appointment for each row execute function bump_revision();

create trigger stage_definition_audit after insert or update or delete on stage_definition for each row execute function audit_row();
create trigger property_audit after insert or update or delete on property for each row execute function audit_row();
create trigger contact_audit after insert or update or delete on contact for each row execute function audit_row();
create trigger contact_point_audit after insert or update or delete on contact_point for each row execute function audit_row();
create trigger project_audit after insert or update or delete on project for each row execute function audit_row();
create trigger project_contact_audit after insert or update or delete on project_contact for each row execute function audit_row();
create trigger project_stage_status_audit after insert or update or delete on project_stage_status for each row execute function audit_row();
create trigger call_activity_audit after insert on call_activity for each row execute function audit_row();
create trigger appointment_audit after insert or update or delete on appointment for each row execute function audit_row();
create trigger encounter_outcome_audit after insert on encounter_outcome for each row execute function audit_row();

do $$
declare t text;
begin
  foreach t in array array['stage_definition', 'property', 'contact', 'contact_point', 'project', 'project_contact',
                           'project_stage_status', 'call_activity', 'appointment', 'encounter_outcome'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = app_company_id()) with check (company_id = app_company_id())', t);
  end loop;
end
$$;

grant select, update on stage_definition to rooftec_app;
grant select, insert, update on property, contact, contact_point, project, project_stage_status, appointment to rooftec_app;
grant select, insert, delete on project_contact to rooftec_app;
grant select, insert on call_activity, encounter_outcome to rooftec_app;
