-- T15 crew records (A16, S18, P11, C1): the crew roster, the documents kept on a job or on a crew member, and the
-- crew's own work days. Value lists (document kinds, media types) are PROPOSED: Carson confirms.
-- No taxpayer identification number is stored anywhere: a W-9 is kept only as a document (a file in the blob store).

-- ---------- crew_member: revisioned; Owner/Admin only ----------
create table crew_member (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  display_name text not null check (length(trim(display_name)) between 1 and 120),
  trades text[] not null default '{}' check (cardinality(trades) <= 20),
  user_id text references auth_user ("id"),
  pay_to text check (pay_to is null or length(pay_to) between 1 and 200),
  payment_terms text check (payment_terms is null or length(payment_terms) between 1 and 200),
  rate_override_cents bigint check (rate_override_cents is null or rate_override_cents > 0),
  form_1099 boolean,                                       -- null = not set
  active boolean not null default true,
  revision integer not null default 1,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, idempotency_key)
);
create unique index crew_member_user_idx on crew_member (company_id, user_id) where user_id is not null;

create function crew_member_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  t text;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin keeps the crew roster' using errcode = 'insufficient_privilege';
  end if;
  foreach t in array new.trades loop
    if t is null or length(t) not between 1 and 60 then
      raise exception 'each trade is 1 to 60 characters' using errcode = 'check_violation';
    end if;
  end loop;
  if new.user_id is not null and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id) then
    if not exists (select 1 from membership m where m.company_id = new.company_id and m.user_id = new.user_id
                   and m.role = 'crew' and m.revoked_at is null) then
      raise exception 'a crew member links only to an active Crew login of the same company' using errcode = 'check_violation';
    end if;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := app_user_id();
    new.created_at := now();
  else
    if new.id is distinct from old.id or new.company_id is distinct from old.company_id or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at or new.idempotency_key is distinct from old.idempotency_key
       or new.request_sha256 is distinct from old.request_sha256 then
      raise exception 'a crew member''s identity and creation record never change' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end
$$;
revoke all on function crew_member_guard() from public;

alter table crew_member enable row level security;
alter table crew_member force row level security;
create policy tenant on crew_member using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on crew_member to rooftec_app;
grant update (display_name, trades, user_id, pay_to, payment_terms, rate_override_cents, form_1099, active) on crew_member to rooftec_app;

create trigger crew_member_guard before insert or update on crew_member for each row execute function crew_member_guard();
create trigger crew_member_revision before update on crew_member for each row execute function bump_revision();
create trigger crew_member_no_delete before delete on crew_member for each row execute function append_only();
create trigger crew_member_no_truncate before truncate on crew_member for each statement execute function append_only();
create trigger crew_member_audit after insert or update on crew_member for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on crew_member for each statement execute function refuse_link_writes();

-- ---------- job_document: append-only; the bytes live in the blob store, the row holds the key and the hash ----------
create table job_document (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid,
  crew_member_id uuid,
  kind text not null check (kind in ('receipt', 'return_photo', 'delivery_photo', 'shift_code_photo', 'inspection_document',
    'warranty_registration', 'exemption_certificate', 'field_form', 'insurance_certificate', 'w9', 'subcontract', 'workers_comp', 'other')),
  blob_key text not null check (length(blob_key) between 1 and 300),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  media_type text not null check (media_type in ('application/pdf', 'image/jpeg', 'image/png')),
  byte_size integer not null check (byte_size between 1 and 50000000),   -- PHO-3
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, crew_member_id) references crew_member (company_id, id),
  constraint one_owner check ((project_id is null) <> (crew_member_id is null))
);
create index job_document_project_idx on job_document (company_id, project_id) where project_id is not null;
create index job_document_crew_idx on job_document (company_id, crew_member_id) where crew_member_id is not null;

create function job_document_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    if not is_active_member(new.company_id, array['crew']::member_role[])
       or new.project_id is null
       or new.kind not in ('delivery_photo', 'return_photo', 'shift_code_photo', 'field_form')
       or not exists (select 1 from crew_assignment a where a.company_id = new.company_id and a.project_id = new.project_id
                      and a.user_id = app_user_id() and a.ended_at is null) then
      raise exception 'only an active Owner/Admin files documents, and Crew only the delivery, return, shift code and field form photos of a job they are assigned to' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if new.kind in ('insurance_certificate', 'w9', 'subcontract', 'workers_comp', 'exemption_certificate') and new.crew_member_id is null then
    raise exception 'a % belongs to a crew member', new.kind using errcode = 'check_violation';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function job_document_guard() from public;

alter table job_document enable row level security;
alter table job_document force row level security;
create policy tenant on job_document using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on job_document to rooftec_app;

create trigger job_document_guard before insert on job_document for each row execute function job_document_guard();
create trigger job_document_append_only before update or delete on job_document for each row execute function append_only();
create trigger job_document_no_truncate before truncate on job_document for each statement execute function append_only();
create trigger job_document_audit after insert on job_document for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on job_document for each statement execute function refuse_link_writes();

-- ---------- crew_document: append-only chain per crew member and kind; Owner/Admin only ----------
create table crew_document (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  crew_member_id uuid not null,
  kind text not null check (kind in ('insurance_certificate', 'w9', 'subcontract', 'workers_comp', 'exemption')),
  job_document_id uuid not null,
  expires_on date,
  supersedes_id uuid,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, supersedes_id),
  foreign key (company_id, crew_member_id) references crew_member (company_id, id),
  foreign key (company_id, job_document_id) references job_document (company_id, id),
  foreign key (company_id, supersedes_id) references crew_document (company_id, id),
  constraint not_self check (supersedes_id is distinct from id),
  constraint expiry_kinds check (expires_on is null or kind in ('insurance_certificate', 'workers_comp', 'exemption'))
);
create index crew_document_chain_idx on crew_document (company_id, crew_member_id, kind);

create function crew_document_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  d job_document%rowtype;
  v_head uuid;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin files a crew member''s documents' using errcode = 'insufficient_privilege';
  end if;
  select * into d from job_document x where x.company_id = new.company_id and x.id = new.job_document_id;
  if not found then
    raise exception 'a crew document names a file of its own company' using errcode = 'foreign_key_violation';
  end if;
  if d.crew_member_id is distinct from new.crew_member_id
     or d.kind is distinct from (case new.kind when 'exemption' then 'exemption_certificate' else new.kind end) then
    raise exception 'the file must belong to the same crew member and be the same kind of document' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('crewdoc:' || new.crew_member_id::text || ':' || new.kind, 0));
  select c.id into v_head from crew_document c
   where c.company_id = new.company_id and c.crew_member_id = new.crew_member_id and c.kind = new.kind
     and not exists (select 1 from crew_document n where n.company_id = c.company_id and n.supersedes_id = c.id);
  if new.supersedes_id is distinct from v_head then
    raise exception 'document_moved: this crew member''s current % document has changed; reload and try again', new.kind using errcode = 'RT409';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function crew_document_guard() from public;

alter table crew_document enable row level security;
alter table crew_document force row level security;
create policy tenant on crew_document using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on crew_document to rooftec_app;

create trigger crew_document_guard before insert on crew_document for each row execute function crew_document_guard();
create trigger crew_document_append_only before update or delete on crew_document for each row execute function append_only();
create trigger crew_document_no_truncate before truncate on crew_document for each statement execute function append_only();
create trigger crew_document_audit after insert on crew_document for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on crew_document for each statement execute function refuse_link_writes();

-- ---------- work_day (020): crew rows ----------
-- A row is the contractor's (no crew member) or a crew member's. The lien deadline keeps reading contractor rows; CLK-9 stays unknown.
alter table work_day drop constraint work_day_party_check;
alter table work_day add column crew_member_id uuid;
alter table work_day add foreign key (company_id, crew_member_id) references crew_member (company_id, id);
alter table work_day add constraint party_shape check (
  (party = 'contractor' and crew_member_id is null) or (party = 'crew' and crew_member_id is not null));

create or replace function work_day_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  cm crew_member%rowtype;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin logs work days' using errcode = 'insufficient_privilege';
  end if;
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a work day belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if a.state <> 'executed' then
    raise exception 'not_executed: work days are logged on an executed agreement' using errcode = 'RT409';
  end if;
  if new.work_day < (a.executed_at at time zone a.time_zone)::date or new.work_day > (now() at time zone a.time_zone)::date then
    raise exception 'a work day is between the executed day and today, in the agreement''s local time (CLK-1)' using errcode = 'check_violation';
  end if;
  if new.corrects_id is not null and not exists (select 1 from work_day w where w.company_id = new.company_id and w.id = new.corrects_id
                                                  and w.agreement_id = new.agreement_id) then
    raise exception 'a correction names a work day of the same agreement' using errcode = 'check_violation';
  end if;
  if new.crew_member_id is not null then
    select * into cm from crew_member x where x.company_id = new.company_id and x.id = new.crew_member_id;
    if not found then
      raise exception 'a crew work day names a crew member of its own company' using errcode = 'foreign_key_violation';
    end if;
    if not cm.active then
      raise exception 'crew_inactive: this crew member is no longer active' using errcode = 'RT409';
    end if;
  end if;
  new.entered_by := app_user_id();
  new.entered_at := now();
  new.entered_xact := current_xact();
  return new;
end
$$;
revoke all on function work_day_guard() from public;
