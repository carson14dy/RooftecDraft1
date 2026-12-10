-- 090: the Calendar's own events, booking requests, the booking availability and the booking contact (A22 engine; plan A22).
--   * calendar_event: the Calendar's own entries: install, delivery, closeout, inspection and office. A date range, with optional start and end
--     times (local to company.time_zone) for a timed entry; an all-day entry has neither. An optional job (project) link and an optional crew
--     member. A cancelled event keeps its reason. It never writes or changes a schedule_entry (029): the production chain stays the Owner/Admin's.
--   * booking_request: a request for a visit (an inspection or an estimate review) at a time, with an address line and notes. It is its own table:
--     the inquiry (041) holds no time. A request is recorded by one server function (server/tools/calendar.ts recordBookingRequest); no public
--     intake route exists (question 17). Reschedule keeps the state pending and the earlier requested time; decline needs a reason.
--   * booking_availability: one row per company, never seeded. Every field is nullable; an empty value falls back to the company's business
--     hours (041). weekly is seven days, Sunday first, each null (closed) or {open, close} as HH:MM (the shape of business_hours.week).
--     Only an active Owner/Admin writes it.
--   * company_booking_value: the company's booking email and phone, append-only with who and when, the way company_support_value (063) keeps the
--     support contact. It starts unset and nothing seeds it. Only an active Owner/Admin writes it.
--   * No dollar amount belongs in any of these rows. A job link is removed with the job when the job is deleted for good (index_purge_project
--     below): a calendar event is deleted, a booking request keeps its row and loses the match.
create table calendar_event (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  membership_id uuid not null,
  project_id uuid,
  kind text not null check (kind in ('install', 'delivery', 'closeout', 'inspection', 'office')),
  title text not null check (length(trim(title)) between 1 and 200),
  starts_on date not null,
  ends_on date not null,
  starts_time time,
  ends_time time,
  state text not null default 'tentative' check (state in ('tentative', 'confirmed', 'cancelled')),
  cancel_reason text check (cancel_reason is null or length(trim(cancel_reason)) between 1 and 500),
  crew_member_id uuid,
  notes text check (notes is null or length(notes) <= 2000),
  idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 200),
  request_sha256 text check (request_sha256 is null or request_sha256 ~ '^[0-9a-f]{64}$'),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, membership_id, idempotency_key),
  foreign key (company_id, membership_id) references membership (company_id, id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, crew_member_id) references crew_member (company_id, id),
  check (starts_on <= ends_on),
  check ((starts_time is null) = (ends_time is null)),
  check (starts_time is null or starts_on < ends_on or starts_time < ends_time),
  check ((state = 'cancelled') = (cancel_reason is not null)),
  check ((idempotency_key is null) = (request_sha256 is null))
);
create index calendar_event_by_day on calendar_event (company_id, starts_on, ends_on);
create index calendar_event_by_project on calendar_event (company_id, project_id);

create table booking_request (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  event_type text not null check (event_type in ('inspection', 'estimate_review')),
  requested_start timestamptz not null,
  requested_end timestamptz not null,
  address_line text check (address_line is null or length(trim(address_line)) between 1 and 200),
  notes text check (notes is null or length(notes) <= 2000),
  state text not null default 'pending' check (state in ('pending', 'accepted', 'declined')),
  decline_reason text check (decline_reason is null or length(trim(decline_reason)) between 1 and 500),
  earlier_start timestamptz,
  earlier_end timestamptz,
  reschedule_reason text check (reschedule_reason is null or length(trim(reschedule_reason)) between 1 and 500),
  project_id uuid,
  decided_by_membership_id uuid,
  decided_at timestamptz,
  idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 200),
  request_sha256 text check (request_sha256 is null or request_sha256 ~ '^[0-9a-f]{64}$'),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, decided_by_membership_id) references membership (company_id, id),
  check (requested_end > requested_start),
  check ((earlier_start is null) = (earlier_end is null) and (earlier_start is null) = (reschedule_reason is null)),
  check ((state = 'declined') = (decline_reason is not null)),
  check ((state = 'pending') = (decided_at is null and decided_by_membership_id is null)),
  check ((idempotency_key is null) = (request_sha256 is null))
);
create index booking_request_by_state on booking_request (company_id, state, requested_start);

create table booking_availability (
  id uuid not null default gen_random_uuid() unique,  -- audit_row names the record by id
  company_id uuid primary key references company (id),
  weekly jsonb check (weekly is null or (jsonb_typeof(weekly) = 'array' and jsonb_array_length(weekly) = 7)),
  notice_hours integer check (notice_hours is null or notice_hours between 0 and 720),
  daily_cap integer check (daily_cap is null or daily_cap between 1 and 50),
  allow_inspection boolean,
  allow_estimate_review boolean,
  revision integer not null default 1,
  updated_at timestamptz not null default now()
);

create table company_booking_value (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  field text not null check (field in ('booking_email', 'booking_phone')),
  value text check (value is null or (length(value) between 1 and 200 and length(trim(value)) > 0)),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id)
);
create index company_booking_value_head on company_booking_value (company_id, field, seq desc);

-- Owner/Admin-only writes (the 063 pattern): the table's owner (a migration or a restore) passes; a request must be an active Owner/Admin.
create function booking_owner_admin_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin changes the booking settings' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if tg_table_name = 'company_booking_value' then
    new.created_by := coalesce(app_user_id(), new.created_by);
    new.created_at := now();
  end if;
  return new;
end
$$;
revoke all on function booking_owner_admin_guard() from public;
create trigger booking_availability_guard before insert or update on booking_availability for each row execute function booking_owner_admin_guard();
create trigger company_booking_value_guard before insert on company_booking_value for each row execute function booking_owner_admin_guard();
create trigger company_booking_value_append_only before update or delete on company_booking_value for each row execute function append_only();
create trigger company_booking_value_no_truncate before truncate on company_booking_value for each statement execute function append_only();
create trigger company_booking_value_audit after insert on company_booking_value for each row execute function audit_row();

do $$
declare t text;
begin
  foreach t in array array['calendar_event', 'booking_request', 'booking_availability', 'company_booking_value'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t);
  end loop;
  foreach t in array array['calendar_event', 'booking_request', 'booking_availability'] loop
    execute format('create trigger %I before update on %I for each row execute function bump_revision()', t || '_revision', t);
  end loop;
  foreach t in array array['calendar_event', 'booking_request'] loop
    execute format('create trigger %I after insert or update or delete on %I for each row execute function audit_row()', t || '_audit', t);
  end loop;
  create trigger booking_availability_audit after insert or update on booking_availability for each row execute function audit_row();
end
$$;
-- A request adds and edits calendar events (a cancelled one stays, with its reason); the creator, the key and the creation record never change after the insert.
grant select, insert on calendar_event to rooftec_app;
grant update (project_id, title, starts_on, ends_on, starts_time, ends_time, state, cancel_reason, crew_member_id, notes) on calendar_event to rooftec_app;
-- A booking request is recorded by the server's one function and then decided; a decision never deletes it.
grant select, insert on booking_request to rooftec_app;
grant update (state, decline_reason, requested_start, requested_end, earlier_start, earlier_end, reschedule_reason, project_id, decided_by_membership_id, decided_at) on booking_request to rooftec_app;
grant select, insert on booking_availability to rooftec_app;
grant update (weekly, notice_hours, daily_cap, allow_inspection, allow_estimate_review) on booking_availability to rooftec_app;
grant select, insert on company_booking_value to rooftec_app;

-- Delete for good (074): a job's calendar events go with it, and a booking request that matched it keeps its row and loses the match.
-- The body is 074's, with those two statements added after the draft rows are emptied. Everything else refuses, as before.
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
  perform set_config('rooftec_purge.project', p_project::text, true);
  delete from project_step_entered where company_id = v_company and project_id = p_project;
  delete from project_lead_type where company_id = v_company and project_id = p_project;
  perform set_config('rooftec_purge.project', '', true);
  delete from project where id = p_project and company_id = v_company;
end
$$;
revoke all on function index_purge_project(uuid, text) from public;
grant execute on function index_purge_project(uuid, text) to rooftec_app;
