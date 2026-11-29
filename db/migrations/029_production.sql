-- T15 production records (CG7, CG8, FX11, A20): who may sign readiness, the install and delivery schedule, the permit,
-- the site review, the money-free work order and the crew's acceptance of it. Value lists (schedule kinds, statuses and
-- reschedule reasons, permit statuses) are PROPOSED: Carson confirms. Every table is append-only; a change is a new row.
-- Errors: 42501 for what is never allowed, RT409 "<code>: <text>" for a conflict with current state, check_violation for
-- a malformed row, foreign_key_violation for a reference outside the company.

-- ---------- readiness_signer: who may record readiness facts (permissions.md) ----------
create function readiness_signer(p_company uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$
    select app_user_id() is not null and exists (
      select 1 from membership m
       where m.company_id = p_company and m.user_id = app_user_id() and m.revoked_at is null
         and (m.role = 'owner_admin' or (m.role = 'estimator' and m.readiness_grant)))
  $$;
revoke all on function readiness_signer(uuid) from public;
grant execute on function readiness_signer(uuid) to rooftec_app;

-- ---------- schedule_entry: append-only chain per project and kind; Owner/Admin only ----------
create table schedule_entry (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  kind text not null check (kind in ('install', 'delivery')),
  starts_on date not null,
  ends_on date not null,
  status text not null check (status in ('tentative', 'confirmed', 'cancelled')),
  crew_member_id uuid,
  supersedes_id uuid,
  reschedule_reason text check (reschedule_reason in ('weather', 'crew', 'materials', 'customer')),
  move_group uuid,                                          -- an install and a delivery that move together share it
  confirmation_note text check (confirmation_note is null or length(trim(confirmation_note)) between 1 and 500),
  confirmation_document_id uuid,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, supersedes_id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, crew_member_id) references crew_member (company_id, id),
  foreign key (company_id, supersedes_id) references schedule_entry (company_id, id),
  foreign key (company_id, confirmation_document_id) references job_document (company_id, id),
  constraint dates_in_order check (starts_on <= ends_on),
  constraint not_self check (supersedes_id is distinct from id),
  constraint confirmed_has_note check (status <> 'confirmed' or confirmation_note is not null)   -- FX11: confirmation is evidence, not a colour
);
create index schedule_entry_project_idx on schedule_entry (company_id, project_id, kind);

create function schedule_entry_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  head schedule_entry%rowtype;
  have_head boolean;
  crew_active boolean;
  changed boolean;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin keeps the schedule' using errcode = 'insufficient_privilege';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('schedule_entry:' || new.project_id::text || ':' || new.kind, 0));
  select s.* into head from schedule_entry s
   where s.company_id = new.company_id and s.project_id = new.project_id and s.kind = new.kind
     and not exists (select 1 from schedule_entry n where n.company_id = s.company_id and n.supersedes_id = s.id)
   limit 1;
  have_head := found;
  if have_head then
    if new.supersedes_id is distinct from head.id then
      raise exception 'schedule_moved: a new % entry supersedes the latest one of this project', new.kind using errcode = 'RT409';
    end if;
  elsif new.supersedes_id is not null then
    raise exception 'schedule_moved: the first % entry of a project supersedes nothing', new.kind using errcode = 'RT409';
  end if;
  -- A reason is required exactly when a superseding entry moves the dates or the crew, or cancels; never otherwise.
  -- Bringing a cancelled entry back is a change too: it names its reason.
  changed := have_head and (new.starts_on is distinct from head.starts_on or new.ends_on is distinct from head.ends_on
                            or new.crew_member_id is distinct from head.crew_member_id or new.status = 'cancelled'
                            or head.status = 'cancelled');
  if changed and new.reschedule_reason is null then
    raise exception 'reschedule_reason: a move of the dates or crew, a cancellation, or the return of a cancelled entry, names its reason' using errcode = 'check_violation';
  end if;
  if not changed and new.reschedule_reason is not null then
    raise exception 'reschedule_reason: a first entry or a confirmation of the same dates and crew has no reschedule reason' using errcode = 'check_violation';
  end if;
  -- Active is checked only when the crew changes and the entry is not a cancellation: a cancel that keeps the crew member
  -- (who may have left since) must go through. Un-cancelling is checked again, like a new assignment.
  if new.crew_member_id is not null and new.status <> 'cancelled'
     and (not have_head or new.crew_member_id is distinct from head.crew_member_id or head.status = 'cancelled') then
    select c.active into crew_active from crew_member c where c.company_id = new.company_id and c.id = new.crew_member_id;
    if not found then
      raise exception 'a schedule entry names a crew member of its own company' using errcode = 'foreign_key_violation';
    end if;
    if not crew_active then
      raise exception 'crew_inactive: the crew member is not active' using errcode = 'RT409';
    end if;
  end if;
  if new.confirmation_document_id is not null and not exists (
       select 1 from job_document d where d.company_id = new.company_id and d.id = new.confirmation_document_id and d.project_id = new.project_id) then
    raise exception 'a confirmation document is a document of the same project' using errcode = 'check_violation';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function schedule_entry_guard() from public;

alter table schedule_entry enable row level security;
alter table schedule_entry force row level security;
create policy tenant on schedule_entry using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on schedule_entry to rooftec_app;

create trigger schedule_entry_guard before insert on schedule_entry for each row execute function schedule_entry_guard();
create trigger schedule_entry_append_only before update or delete on schedule_entry for each row execute function append_only();
create trigger schedule_entry_no_truncate before truncate on schedule_entry for each statement execute function append_only();
create trigger schedule_entry_audit after insert on schedule_entry for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on schedule_entry for each statement execute function refuse_link_writes();

-- ---------- permit: append-only chain; the current permit of a project is the row nothing supersedes (plan 1.4g, A10) ----------
-- Each row names the row it replaces, as schedule_entry and work_order_version do, so two saves that start together cannot both win:
-- one advisory lock per project, then the new row must supersede the current one (RT409 permit_moved otherwise).
-- Six signed states. Required starts at Yes with "City of Sioux Falls" for a Sioux Falls address (the app sets it; the
-- database keeps what was written). "No permit needed" keeps its reason. Each value keeps where it came from: typed
-- (no entry in sources) or from the City (an entry with the day and who confirmed it; the lookup is A15d). There is no
-- permit-holder, owner, contractor or contact column. Fee and card fee are job costs, never a quote line. Expiry is not
-- stored: it is computed from the issued day and the unset PRM-1 (packages/domain/src/permit.ts).
create table permit (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  permit_required text not null check (permit_required in ('yes', 'no', 'unknown')),
  no_permit_reason text check (no_permit_reason is null or length(trim(no_permit_reason)) between 1 and 500),
  status text check (status in ('drafted', 'applied', 'pulled', 'posted', 'inspection_scheduled', 'completed')),
  authority text check (authority is null or length(authority) between 1 and 200),
  permit_number text check (permit_number is null or length(permit_number) between 1 and 100),
  fee_cents bigint check (fee_cents is null or fee_cents >= 0),
  card_fee_cents bigint check (card_fee_cents is null or card_fee_cents >= 0),
  applied_on date,
  issued_on date,
  finaled_on date,
  inspections jsonb not null default '[]' check (jsonb_typeof(inspections) = 'array' and jsonb_array_length(inspections) <= 50),
  posted_card_photo_id uuid,
  file_ids uuid[] not null default '{}' check (cardinality(file_ids) <= 50),
  sources jsonb not null default '{}' check (jsonb_typeof(sources) = 'object'),
  supersedes_id uuid,                                       -- the record this one replaces; null only for a project's first
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, supersedes_id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, posted_card_photo_id) references photo (company_id, id),
  foreign key (company_id, supersedes_id) references permit (company_id, id),
  constraint not_self check (supersedes_id is distinct from id),
  constraint status_with_required check ((permit_required = 'yes') = (status is not null)),
  constraint reason_with_no check ((permit_required = 'no') = (no_permit_reason is not null))
);
create index permit_project_idx on permit (company_id, project_id, created_at desc);

create function permit_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  src record;
  fid uuid;
  head_id uuid;
begin
  -- Only an active Owner/Admin writes the permit record now. The General contractor joins them when A14 adds the role; the
  -- Project manager and Sales (an Estimator here) read it and are refused every write.
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin records a permit' using errcode = 'insufficient_privilege';
  end if;
  -- "No permit needed" and its reason: the Owner or an Admin alone, a fixed lock that no later role joins.
  if new.permit_required = 'no' and not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin records "No permit needed"' using errcode = 'insufficient_privilege';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('permit:' || new.project_id::text, 0));
  select p.id into head_id from permit p
   where p.company_id = new.company_id and p.project_id = new.project_id
     and not exists (select 1 from permit n where n.company_id = p.company_id and n.supersedes_id = p.id)
   limit 1;
  if new.supersedes_id is distinct from head_id then
    raise exception 'permit_moved: a new permit record supersedes the current one of this project' using errcode = 'RT409';
  end if;
  if new.posted_card_photo_id is not null and not exists (
    select 1 from photo p where p.company_id = new.company_id and p.id = new.posted_card_photo_id and p.project_id = new.project_id) then
    raise exception 'the posted-card photo is a photo of the same job' using errcode = 'check_violation';
  end if;
  foreach fid in array new.file_ids loop
    if not exists (select 1 from job_document d where d.company_id = new.company_id and d.id = fid and d.project_id = new.project_id and d.kind = 'permit') then
      raise exception 'a permit file is a Permit-kind file of the same job' using errcode = 'check_violation';
    end if;
  end loop;
  -- A source line belongs to a value the City can give; inspections and fees are never in its data, so they stay typed.
  for src in select key, value from jsonb_each(new.sources) loop
    if src.key not in ('permitNumber', 'status', 'appliedOn', 'issuedOn', 'finaledOn')
       or jsonb_typeof(src.value) <> 'object' or coalesce(src.value ->> 'on', '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(src.value ->> 'confirmedBy', '') = '' then
      raise exception 'a permit source names a City value, the day it was read and who confirmed it' using errcode = 'check_violation';
    end if;
    if (src.key = 'permitNumber' and new.permit_number is null) or (src.key = 'status' and new.status is null)
       or (src.key = 'appliedOn' and new.applied_on is null) or (src.key = 'issuedOn' and new.issued_on is null)
       or (src.key = 'finaledOn' and new.finaled_on is null) then
      raise exception 'a source line belongs to a value that is recorded' using errcode = 'check_violation';
    end if;
  end loop;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function permit_guard() from public;

alter table permit enable row level security;
alter table permit force row level security;
create policy tenant on permit using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on permit to rooftec_app;

create trigger permit_guard before insert on permit for each row execute function permit_guard();
create trigger permit_append_only before update or delete on permit for each row execute function append_only();
create trigger permit_no_truncate before truncate on permit for each statement execute function append_only();
create trigger permit_audit after insert on permit for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on permit for each statement execute function refuse_link_writes();

-- ---------- site_review (A20): an attestation by the person who looked, not a certification ----------
create table site_review (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  schedule_entry_id uuid not null,
  weather_ok boolean not null,
  site_ok boolean not null,
  safety_note text check (safety_note is null or length(trim(safety_note)) between 1 and 500),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, schedule_entry_id) references schedule_entry (company_id, id)
);
create index site_review_project_idx on site_review (company_id, project_id, created_at desc);

create function site_review_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not readiness_signer(new.company_id) then
    raise exception 'only an active Owner/Admin or an Estimator with the readiness grant records a site review' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from schedule_entry e where e.company_id = new.company_id and e.id = new.schedule_entry_id
                  and e.project_id = new.project_id and e.kind = 'install') then
    raise exception 'a site review is of an install entry of the same project' using errcode = 'check_violation';
  end if;
  -- Of the current install entry only: not one a later entry replaced, and not a cancelled one. Same lock as the schedule's.
  perform pg_advisory_xact_lock(hashtextextended('schedule_entry:' || new.project_id::text || ':install', 0));
  if exists (select 1 from schedule_entry e where e.company_id = new.company_id and e.id = new.schedule_entry_id
              and (e.status = 'cancelled' or exists (select 1 from schedule_entry n where n.company_id = e.company_id and n.supersedes_id = e.id))) then
    raise exception 'schedule_moved: a site review is of the current install entry, which is not cancelled' using errcode = 'RT409';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function site_review_guard() from public;

alter table site_review enable row level security;
alter table site_review force row level security;
create policy tenant on site_review using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on site_review to rooftec_app;

create trigger site_review_guard before insert on site_review for each row execute function site_review_guard();
create trigger site_review_append_only before update or delete on site_review for each row execute function append_only();
create trigger site_review_no_truncate before truncate on site_review for each statement execute function append_only();
create trigger site_review_audit after insert on site_review for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on site_review for each statement execute function refuse_link_writes();

-- ---------- work_order_version: money-free JSON bound to the contract version; append-only chain per project ----------
create table work_order_version (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  agreement_id uuid not null,
  number integer not null check (number between 1 and 100),
  supersedes_id uuid,
  contract_version_id uuid not null,
  schema text not null check (schema = 'rooftec.work-order/1'),
  content_json text not null,
  content_sha256 text not null,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, supersedes_id),
  unique (company_id, project_id, number),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  foreign key (company_id, supersedes_id) references work_order_version (company_id, id),
  foreign key (company_id, contract_version_id) references estimate_version (company_id, id),
  constraint first_has_no_prior check ((number = 1) = (supersedes_id is null)),
  constraint content_hash check (content_sha256 = encode(sha256(convert_to(content_json, 'UTF8')), 'hex')),
  -- A key-level scan plus "$" (the same key list as MONEY_KEY in packages/domain/src/work-order.ts): a value scan would
  -- refuse ordinary words such as "separate".
  constraint no_money check (content_json !~* '"[^"]*(cents|price|cost|total|rate|margin|amount|balance|paid|due)[^"]*"[[:space:]]*:'
                             and position('$' in content_json) = 0)
);
create index work_order_version_project_idx on work_order_version (company_id, project_id, number);

create function work_order_version_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  head work_order_version%rowtype;
  have_head boolean;
  doc jsonb;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin writes a work order' using errcode = 'insufficient_privilege';
  end if;
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a work order belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if a.project_id <> new.project_id then
    raise exception 'a work order names the agreement of its own project' using errcode = 'check_violation';
  end if;
  if a.state <> 'executed' then
    raise exception 'not_executed: a work order is written on an executed agreement' using errcode = 'RT409';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('work_order:' || new.project_id::text, 0));
  if new.contract_version_id is distinct from agreement_contract_version(new.company_id, new.agreement_id) then
    raise exception 'contract_version_moved: the work order names the current contract version' using errcode = 'RT409';
  end if;
  select w.* into head from work_order_version w
   where w.company_id = new.company_id and w.project_id = new.project_id
     and not exists (select 1 from work_order_version n where n.company_id = w.company_id and n.supersedes_id = w.id)
   limit 1;
  have_head := found;
  if (have_head and (new.number is distinct from head.number + 1 or new.supersedes_id is distinct from head.id))
     or (not have_head and (new.number is distinct from 1 or new.supersedes_id is not null)) then
    raise exception 'work_order_moved: a new work order version follows the latest one of this project' using errcode = 'RT409';
  end if;
  begin
    doc := new.content_json::jsonb;
  exception when others then
    raise exception 'the work order content is a JSON document' using errcode = 'check_violation';
  end;
  if jsonb_typeof(doc) <> 'object' or doc -> 'schema' is distinct from to_jsonb(new.schema::text)
     or doc -> 'number' is distinct from to_jsonb(new.number) then
    raise exception 'the work order content is an object naming its schema and its own number' using errcode = 'check_violation';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function work_order_version_guard() from public;

alter table work_order_version enable row level security;
alter table work_order_version force row level security;
create policy tenant on work_order_version using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on work_order_version to rooftec_app;

create trigger work_order_version_guard before insert on work_order_version for each row execute function work_order_version_guard();
create trigger work_order_version_append_only before update or delete on work_order_version for each row execute function append_only();
create trigger work_order_version_no_truncate before truncate on work_order_version for each statement execute function append_only();
create trigger work_order_version_audit after insert on work_order_version for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on work_order_version for each statement execute function refuse_link_writes();

-- ---------- work_order_acceptance: the crew's decision on the latest work order version ----------
create table work_order_acceptance (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  work_order_version_id uuid not null,
  crew_member_id uuid not null,
  decision text not null check (decision in ('accepted', 'rejected')),
  typed_name text not null check (length(trim(typed_name)) between 1 and 120),
  reason text check (reason is null or length(trim(reason)) between 1 and 500),
  on_behalf boolean not null,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, work_order_version_id, crew_member_id),
  foreign key (company_id, work_order_version_id) references work_order_version (company_id, id),
  foreign key (company_id, crew_member_id) references crew_member (company_id, id),
  constraint reason_when_rejected check ((decision = 'rejected') = (reason is not null))
);

create function work_order_acceptance_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v work_order_version%rowtype;
  m crew_member%rowtype;
begin
  -- Who may decide comes first, so a refused person learns nothing about the version.
  if new.on_behalf then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin records a decision on behalf of a crew member' using errcode = 'insufficient_privilege';
    end if;
  elsif not is_active_member(new.company_id, array['crew']::member_role[]) then
    raise exception 'only an active Crew login decides for itself' using errcode = 'insufficient_privilege';
  end if;
  select * into v from work_order_version w where w.company_id = new.company_id and w.id = new.work_order_version_id;
  if not found then
    raise exception 'a decision names a work order version of its own company' using errcode = 'foreign_key_violation';
  end if;
  select * into m from crew_member c where c.company_id = new.company_id and c.id = new.crew_member_id;
  if not found then
    raise exception 'a decision names a crew member of its own company' using errcode = 'foreign_key_violation';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('work_order:' || v.project_id::text, 0));
  if exists (select 1 from work_order_version n where n.company_id = v.company_id and n.supersedes_id = v.id) then
    raise exception 'work_order_superseded: a newer work order version exists; decide on that one' using errcode = 'RT409';
  end if;
  if not new.on_behalf then
    if m.user_id is distinct from app_user_id() or not m.active
       or not exists (select 1 from crew_assignment a where a.company_id = new.company_id and a.project_id = v.project_id
                      and a.user_id = app_user_id() and a.ended_at is null) then
      raise exception 'a crew member decides only for themselves, on a job they are assigned to' using errcode = 'insufficient_privilege';
    end if;
  elsif not m.active then
    raise exception 'crew_inactive: the crew member is not active' using errcode = 'RT409';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function work_order_acceptance_guard() from public;

alter table work_order_acceptance enable row level security;
alter table work_order_acceptance force row level security;
create policy tenant on work_order_acceptance using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on work_order_acceptance to rooftec_app;

create trigger work_order_acceptance_guard before insert on work_order_acceptance for each row execute function work_order_acceptance_guard();
create trigger work_order_acceptance_append_only before update or delete on work_order_acceptance for each row execute function append_only();
create trigger work_order_acceptance_no_truncate before truncate on work_order_acceptance for each statement execute function append_only();
create trigger work_order_acceptance_audit after insert on work_order_acceptance for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on work_order_acceptance for each statement execute function refuse_link_writes();
