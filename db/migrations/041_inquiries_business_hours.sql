-- 041: opportunity leads and business hours (A19; plan Pipeline row, "Opportunity leads").
--   * inquiry: a lead nobody has filed yet (a storm opportunity, a website form or a booking request). It has no price, no amount
--     and no job number: it becomes a Project, and so gets its P-number, only when a person files it (server/inquiries.ts).
--     filed_project_id is null until then; a dismissed inquiry keeps its reason and who dismissed it.
--   * business_hours: one row per company, seven weekdays of open and close local times in company.time_zone (index 0 is Sunday;
--     null is closed). A company with no row has the default reading of 2026-12-08 for Carson to overrule: Monday to Friday
--     08:00 to 17:00, closed weekends (packages/domain/src/business-minutes.ts; constants.md holds no hours line).
--   * The wait timer of an open inquiry is business minutes worked out at read time; no background job.
create table inquiry (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  property_id uuid,
  address_line text check (address_line is null or length(address_line) between 1 and 200),
  city text check (city is null or length(city) between 1 and 100),
  source_kind text not null check (source_kind in ('storm_opportunity', 'website_form', 'booking_request')),
  received_at timestamptz not null default now(),
  notes text check (notes is null or length(notes) <= 2000),
  filed_project_id uuid,
  dismissed_at timestamptz,
  dismissed_by text references auth_user ("id"),
  dismissed_reason text check (dismissed_reason is null or length(dismissed_reason) between 1 and 500),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, property_id) references property (company_id, id),
  foreign key (company_id, filed_project_id) references project (company_id, id),
  check (property_id is not null or address_line is not null),
  check ((dismissed_at is null) = (dismissed_by is null) and (dismissed_at is null) = (dismissed_reason is null)),
  check (filed_project_id is null or dismissed_at is null)
);
create index inquiry_open on inquiry (company_id, received_at) where filed_project_id is null and dismissed_at is null;

create table business_hours (
  id uuid not null default gen_random_uuid() unique,  -- audit_row names the record by id
  company_id uuid primary key references company (id),
  week jsonb not null check (jsonb_typeof(week) = 'array' and jsonb_array_length(week) = 7),
  revision integer not null default 1,
  updated_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['inquiry', 'business_hours'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
    execute format('create trigger %I before update on %I for each row execute function bump_revision()', t || '_revision', t);
    execute format('create trigger %I after insert or update on %I for each row execute function audit_row()', t || '_audit', t);
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t);
  end loop;
end
$$;
-- Requests only read and file or dismiss an inquiry; one is created by a later storm-day job or an intake route, as the owner.
grant select on inquiry to rooftec_app;
grant update (filed_project_id, dismissed_at, dismissed_by, dismissed_reason) on inquiry to rooftec_app;
grant select, insert on business_hours to rooftec_app;
grant update (week) on business_hours to rooftec_app;
