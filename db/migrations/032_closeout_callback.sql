-- T15 closeout and callbacks (C.5, C.6, N18-12). Value lists are PROPOSED: Carson confirms.
-- Edited in place, A12a round 1 (2026-11-29): completion_record gains the entered completed_on day and the physical correction
-- chain; closing reads the current certificate and warranty, and a callback closes on its own rule (see completion_record_guard).
-- Physical completion, paperwork completion and closed are three independent records; paid is never stored, it is
-- computed from the ledger (agreement_paid), so complete-but-unpaid is a valid state. A callback is a Project that does
-- work on the original contract: it has no quote, its cost posts to the original job, and its columns never change.
-- Every table here is append-only and tenant-isolated; the guards below carry no owner-role shortcut.

-- ---------- company: the labor warranty years setting ----------
-- Null is "Not set": there is no default (question 58: 5 years is a suggestion, 10 the standard other choice, and nothing
-- here or in any function reads either as the company's value). While it is null no warranty document is stored and closing
-- is refused with labor_years_not_set. The company table already has its update grant and guard.
alter table company add column labor_warranty_years smallint check (labor_warranty_years is null or labor_warranty_years between 1 and 99);

-- ---------- project: callback columns, and DUP-1 beside an open original ----------
alter table project add column callback_of_project_id uuid;
alter table project add column callback_of_version_id uuid;
alter table project add constraint project_callback_project_fk foreign key (company_id, callback_of_project_id) references project (company_id, id);
alter table project add constraint project_callback_version_fk foreign key (company_id, callback_of_version_id) references estimate_version (company_id, id);
alter table project add constraint callback_pair check ((callback_of_project_id is null) = (callback_of_version_id is null));
alter table project add constraint callback_not_self check (callback_of_project_id is distinct from id);
create index project_callback_idx on project (company_id, callback_of_project_id) where callback_of_project_id is not null;

-- DUP-1 as 002 made it, with callbacks carved out: a callback opens beside its open original of the same work type.
drop index project_one_open_per_work_type;
create unique index project_one_open_per_work_type on project (company_id, property_id, work_type)
  where status = 'open' and repeat_of is null and callback_of_project_id is null;

-- ---------- punch_item: an append-only chain per item ----------
create table punch_item (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  text text not null check (length(trim(text)) between 1 and 500),
  status text not null check (status in ('open', 'done')),
  photo_id uuid,
  supersedes_id uuid,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, supersedes_id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, photo_id) references photo (company_id, id),
  foreign key (company_id, supersedes_id) references punch_item (company_id, id),
  constraint punch_not_self check (supersedes_id is distinct from id)
);
create index punch_item_project_idx on punch_item (company_id, project_id);

-- ---------- closeout_check: the latest row per line is current ----------
create table closeout_check (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  line_key text not null check (line_key in ('stage_photos', 'punch_list', 'cleanup', 'inspection_documents', 'warranty_packet', 'customer_walkthrough')),
  done boolean not null,
  evidence_table text check (evidence_table is null or length(trim(evidence_table)) between 1 and 60),
  evidence_id text check (evidence_id is null or length(trim(evidence_id)) between 1 and 100),
  note text check (note is null or length(trim(note)) between 1 and 500),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id),
  constraint evidence_pair check ((evidence_table is null) = (evidence_id is null))
);
create index closeout_check_project_idx on closeout_check (company_id, project_id, line_key, created_at);

-- ---------- completion_record: physical, paperwork, closed ----------
create table completion_record (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  kind text not null check (kind in ('physical', 'paperwork', 'closed')),
  -- The day the work was physically finished, as the Owner/Admin enters it (A12a round 1, 2026-11-29): the lien reader's cutoff
  -- reads this day, never the day the record was made, so recording it late cannot move the cutoff later.
  completed_on date,
  -- A correction of the physical record: a later row that names the head and may only move the day earlier.
  supersedes_id uuid,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, supersedes_id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, supersedes_id) references completion_record (company_id, id),
  constraint completed_on_physical check ((kind = 'physical') = (completed_on is not null)),
  constraint supersedes_physical check (supersedes_id is null or kind = 'physical'),
  constraint completion_not_self check (supersedes_id is distinct from id)
);
-- One first record of each kind per project; a correction of the physical record is a later row that names its head.
create unique index completion_record_first on completion_record (company_id, project_id, kind) where supersedes_id is null;

-- ---------- closeout_document: the completion certificate and the warranty, stored byte for byte ----------
create table closeout_document (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  agreement_id uuid not null,
  kind text not null check (kind in ('completion_certificate', 'warranty')),
  schema text not null,
  contract_version_id uuid not null,
  media_type text not null default 'application/pdf' check (media_type = 'application/pdf'),
  canonical_json text not null,
  canonical_sha256 text not null,
  pdf bytea not null,
  byte_size integer not null,
  sha256 text not null,
  number text,
  number_unknown_reason text check (number_unknown_reason is null or length(trim(number_unknown_reason)) between 1 and 200),
  supersedes_id uuid,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, supersedes_id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  foreign key (company_id, contract_version_id) references estimate_version (company_id, id),
  foreign key (company_id, supersedes_id) references closeout_document (company_id, id),
  constraint number_or_reason check ((number is null) = (number_unknown_reason is not null)),
  constraint kind_schema check ((kind = 'completion_certificate' and schema = 'rooftec.completion-certificate/1')
                                or (kind = 'warranty' and schema = 'rooftec.warranty/1')),
  constraint canonical_json_hash check (canonical_sha256 = encode(sha256(convert_to(canonical_json, 'UTF8')), 'hex')),
  constraint pdf_shape check (octet_length(pdf) between 5 and 2000000 and substring(pdf from 1 for 5) = '\x255044462d'::bytea),
  constraint pdf_size check (byte_size = octet_length(pdf)),
  constraint pdf_hash check (sha256 = encode(sha256(pdf), 'hex'))
);
create index closeout_document_project_idx on closeout_document (company_id, project_id, kind);

-- ---------- warranty_record: the facts a warranty prints, an append-only chain ----------
-- No squares column: an area is never stored (QTY-4, the T11 schema test); the warranty reads the measured squares from
-- the contract version's frozen snapshot when it is rendered.
create table warranty_record (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  labor_years smallint check (labor_years is null or labor_years between 1 and 99),
  manufacturer_registration_number text check (manufacturer_registration_number is null or length(trim(manufacturer_registration_number)) between 1 and 100),
  product text check (product is null or length(trim(product)) between 1 and 200),
  color text check (color is null or length(trim(color)) between 1 and 100),
  starts_on date,
  shift_code_document_id uuid,
  receipt_document_id uuid,
  registration_document_id uuid,
  supersedes_id uuid,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, supersedes_id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, shift_code_document_id) references job_document (company_id, id),
  foreign key (company_id, receipt_document_id) references job_document (company_id, id),
  foreign key (company_id, registration_document_id) references job_document (company_id, id),
  foreign key (company_id, supersedes_id) references warranty_record (company_id, id),
  constraint warranty_not_self check (supersedes_id is distinct from id)
);
create index warranty_record_project_idx on warranty_record (company_id, project_id);

-- ---------- functions ----------
-- Paid is computed, never stored (C.5): outstanding, pending and held are all zero. Mirrors completionFlags in
-- packages/domain/src/closeout.ts: outstanding = max(0, contract - credits - collected); pending = manual pending rows no
-- settled or failed row relates to; held = manual held_by_mortgagee rows no released_by_mortgagee row relates to.
create function agreement_paid(p_company uuid, p_agreement uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$
    select coalesce(
      contract_total_cents(p_company, p_agreement)
        - (select coalesce(sum(m.amount_cents), 0) from payment_document m
            where m.company_id = p_company and m.agreement_id = p_agreement and m.kind = 'credit_memo')
        - money_collected(p_company, p_agreement) <= 0
      and not exists (select 1 from payment_event e
                       where e.company_id = p_company and e.agreement_id = p_agreement and e.capability_mode = 'manual' and e.kind = 'pending'
                         and not exists (select 1 from payment_event r where r.company_id = e.company_id and r.relates_to_id = e.id and r.kind in ('settled', 'failed')))
      and not exists (select 1 from payment_event e
                       where e.company_id = p_company and e.agreement_id = p_agreement and e.capability_mode = 'manual' and e.kind = 'held_by_mortgagee'
                         and not exists (select 1 from payment_event r where r.company_id = e.company_id and r.relates_to_id = e.id and r.kind = 'released_by_mortgagee')),
      false)
  $$;
revoke all on function agreement_paid(uuid, uuid) from public;
grant execute on function agreement_paid(uuid, uuid) to rooftec_app;

-- A certificate is current only while it prints the physical completion day as it stands: a correction of the day (an earlier day,
-- the safe direction for the lien) makes the rendered certificate stale, so closing needs a new one and a queued delivery of the old
-- one is suppressed (A12a round 2, 2026-11-29).
create function certificate_current(p_company uuid, p_project uuid, p_canonical text) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$ select exists (select 1 from completion_record r
                        where r.company_id = p_company and r.project_id = p_project and r.kind = 'physical'
                          and not exists (select 1 from completion_record n where n.company_id = r.company_id and n.supersedes_id = r.id)
                          and to_char(r.completed_on, 'YYYY-MM-DD') = (p_canonical::jsonb ->> 'physicalCompletionOn')) $$;
revoke all on function certificate_current(uuid, uuid, text) from public;
grant execute on function certificate_current(uuid, uuid, text) to rooftec_app;

-- A cost row posts to its own project, or, for a callback, to the original job. Carries 030's function forward whole.
create or replace function cost_posts_to_allowed(p_company uuid, p_project uuid, p_posts_to uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$ select p_posts_to = p_project
            or coalesce(p_posts_to = (select p.callback_of_project_id from project p where p.company_id = p_company and p.id = p_project), false) $$;
revoke all on function cost_posts_to_allowed(uuid, uuid, uuid) from public;
grant execute on function cost_posts_to_allowed(uuid, uuid, uuid) to rooftec_app;

-- ---------- guards ----------
create function punch_item_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  prev punch_item%rowtype;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin keeps the punch list' using errcode = 'insufficient_privilege';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('closeout:' || new.project_id::text, 0));
  if new.photo_id is not null and not exists (
    select 1 from photo p where p.company_id = new.company_id and p.id = new.photo_id and p.project_id = new.project_id
  ) then
    raise exception 'a punch item''s photo is a photo of the same project' using errcode = 'check_violation';
  end if;
  if new.supersedes_id is not null then
    select * into prev from punch_item x where x.company_id = new.company_id and x.id = new.supersedes_id;
    if not found then
      raise exception 'a later punch row supersedes a row in its own company' using errcode = 'foreign_key_violation';
    end if;
    if prev.project_id <> new.project_id then
      raise exception 'a later punch row keeps the project' using errcode = 'check_violation';
    end if;
    if exists (select 1 from punch_item s where s.company_id = new.company_id and s.supersedes_id = prev.id) then
      raise exception 'punch_moved: that punch item changed since it was read' using errcode = 'RT409';
    end if;
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function punch_item_guard() from public;

create function closeout_check_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin records a closeout check' using errcode = 'insufficient_privilege';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function closeout_check_guard() from public;

-- The codes are completionAllowed's (packages/domain/src/closeout.ts), the first one that applies.
create function completion_record_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  s photo_stage;
  v_version uuid;
  v_has boolean;
  v_callback boolean;
  v_today date;
  v_first date;
  v_floor date;
  prev completion_record%rowtype;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin records completion' using errcode = 'insufficient_privilege';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('closeout:' || new.project_id::text, 0));
  select * into a from agreement x where x.company_id = new.company_id and x.project_id = new.project_id and x.state = 'executed'
   order by x.executed_at desc limit 1;
  v_has := found;
  v_callback := exists (select 1 from project p where p.company_id = new.company_id and p.id = new.project_id and p.callback_of_project_id is not null);

  if new.kind = 'physical' then
    -- The day is entered: not in the future (company time), not before the first work day when any is recorded. A correction
    -- names the head and only moves the day earlier (the safe direction for the lien cutoff).
    if new.completed_on is null then
      raise exception 'completed_on_required: the day the work was finished is entered' using errcode = 'check_violation';
    end if;
    select (now() at time zone c.time_zone)::date into v_today from company c where c.id = new.company_id;
    if new.completed_on > v_today then
      raise exception 'completed_on_future: the completion day is not in the future' using errcode = 'RT409';
    end if;
    select min(w.work_day) into v_first from work_day w join agreement x on x.company_id = w.company_id and x.id = w.agreement_id
     where w.company_id = new.company_id and x.project_id = new.project_id and w.kind = 'work' and w.party = 'contractor'
       and not exists (select 1 from work_day n where n.company_id = w.company_id and n.corrects_id = w.id);
    if v_first is not null and new.completed_on < v_first then
      raise exception 'completed_on_before_work: the completion day is not before the first work day' using errcode = 'RT409';
    end if;
    -- Nor before the job began: the agreement's execution day, or for a callback the day its project was made (round 2).
    if v_callback then
      select (p.created_at at time zone c.time_zone)::date into v_floor from project p, company c
       where p.company_id = new.company_id and p.id = new.project_id and c.id = p.company_id;
    elsif v_has then
      select (a.executed_at at time zone c.time_zone)::date into v_floor from company c where c.id = new.company_id;
    end if;
    if v_floor is not null and new.completed_on < v_floor then
      raise exception 'completed_on_before_start: the completion day is not before the job began (%)', v_floor using errcode = 'RT409';
    end if;
    if new.supersedes_id is not null then
      select * into prev from completion_record x where x.company_id = new.company_id and x.id = new.supersedes_id;
      if not found or prev.kind <> 'physical' or prev.project_id <> new.project_id then
        raise exception 'a correction names the physical record of its own project' using errcode = 'check_violation';
      end if;
      if exists (select 1 from completion_record n where n.company_id = new.company_id and n.supersedes_id = prev.id) then
        raise exception 'completion_moved: the physical completion changed since it was read' using errcode = 'RT409';
      end if;
      if new.completed_on >= prev.completed_on then
        raise exception 'completed_on_not_earlier: a correction only moves the completion day earlier' using errcode = 'RT409';
      end if;
      new.created_by := app_user_id();
      new.created_at := now();
      new.created_xact := current_xact();
      return new;
    end if;
    foreach s in array enum_range(null::photo_stage) loop
      if not exists (select 1 from photo p where p.company_id = new.company_id and p.project_id = new.project_id and p.stage = s and p.state = 'synced') then
        raise exception 'missing_stage_photo:%: a synced photo of the % stage is needed', s, s using errcode = 'RT409';
      end if;
    end loop;
    if exists (select 1 from punch_item p where p.company_id = new.company_id and p.project_id = new.project_id and p.status = 'open'
                  and not exists (select 1 from punch_item n where n.company_id = p.company_id and n.supersedes_id = p.id)) then
      raise exception 'punch_open: an open punch item remains' using errcode = 'RT409';
    end if;

  elsif new.kind = 'paperwork' then
    if new.completed_on is not null or new.supersedes_id is not null then
      raise exception 'only a physical record carries a completion day' using errcode = 'check_violation';
    end if;
    if v_has then
      v_version := agreement_contract_version(a.company_id, a.id);
    end if;
    if not exists (select 1 from closeout_document d where d.company_id = new.company_id and d.project_id = new.project_id
                      and d.kind = 'completion_certificate' and d.contract_version_id = v_version
                      and certificate_current(d.company_id, d.project_id, d.canonical_json)) then
      raise exception 'certificate_missing: the completion certificate for the contract version is not rendered' using errcode = 'RT409';
    end if;
    if not exists (select 1 from closeout_document d where d.company_id = new.company_id and d.project_id = new.project_id
                      and d.kind = 'warranty' and d.contract_version_id = v_version) then
      raise exception 'warranty_missing: the warranty for the contract version is not rendered' using errcode = 'RT409';
    end if;

  else
    if new.completed_on is not null or new.supersedes_id is not null then
      raise exception 'only a physical record carries a completion day' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from completion_record c where c.company_id = new.company_id and c.project_id = new.project_id and c.kind = 'physical') then
      raise exception 'physical_missing: physical completion is not recorded' using errcode = 'RT409';
    end if;
    if v_callback then
      -- A callback is work on the original contract with nothing sold (2026-11-29, recommended answer taken under Carson's rule): it
      -- closes without the paid rule, the paperwork record, the certificate and the warranty, but not past its own permit, if it has one.
      if exists (select 1 from permit p where p.company_id = new.company_id and p.project_id = new.project_id
                    and not exists (select 1 from permit n where n.company_id = p.company_id and n.supersedes_id = p.id))
         and not exists (select 1 from permit p where p.company_id = new.company_id and p.project_id = new.project_id
                    and not exists (select 1 from permit n where n.company_id = p.company_id and n.supersedes_id = p.id)
                    and (p.permit_required = 'no' or (p.permit_required = 'yes' and p.status = 'completed'))) then
        raise exception 'permit_final_not_passed: Permit: final inspection not passed' using errcode = 'RT409';
      end if;
      new.created_by := app_user_id();
      new.created_at := now();
      new.created_xact := current_xact();
      return new;
    end if;
    if not exists (select 1 from completion_record c where c.company_id = new.company_id and c.project_id = new.project_id and c.kind = 'paperwork') then
      raise exception 'paperwork_missing: paperwork completion is not recorded' using errcode = 'RT409';
    end if;
    -- The certificate and the warranty must be the ones for the contract version as it stands now (a change accepted after the
    -- paperwork makes the old ones stale), not only a paperwork record.
    if v_has then
      v_version := agreement_contract_version(a.company_id, a.id);
    end if;
    if not exists (select 1 from closeout_document d where d.company_id = new.company_id and d.project_id = new.project_id
                      and d.kind = 'completion_certificate' and d.contract_version_id = v_version
                      and certificate_current(d.company_id, d.project_id, d.canonical_json)) then
      raise exception 'certificate_missing: the completion certificate for the contract version is not rendered' using errcode = 'RT409';
    end if;
    if not exists (select 1 from closeout_document d where d.company_id = new.company_id and d.project_id = new.project_id
                      and d.kind = 'warranty' and d.contract_version_id = v_version) then
      raise exception 'warranty_missing: the warranty for the contract version is not rendered' using errcode = 'RT409';
    end if;
    if not v_has then
      raise exception 'paid_unknown: paid status unknown, there is no executed agreement' using errcode = 'RT409';
    end if;
    -- A payment is written under this lock (017's guard), so the ledger cannot change between this check and the commit.
    perform pg_advisory_xact_lock(hashtextextended('pay:' || a.id::text, 0));
    if not agreement_paid(a.company_id, a.id) then
      raise exception 'not_paid: a balance, a pending payment or a held payment remains' using errcode = 'RT409';
    end if;
    -- The labor warranty years are the company's own value; while unset, closing lists it as a reason (A12a, question 58).
    if (select c.labor_warranty_years from company c where c.id = new.company_id) is null then
      raise exception 'labor_years_not_set: Warranty: labor years not set' using errcode = 'RT409';
    end if;
    -- The permit gate (plan 1.4g, W44; Carson, 2026-11-18, "defaults on all"): the final inspection has passed (Completed), or "No permit needed"
    -- is recorded (the table holds its reason). Only closing reads it; the certificate and the paperwork steps are not blocked by it.
    if not exists (select 1 from permit p where p.company_id = new.company_id and p.project_id = new.project_id
                      and not exists (select 1 from permit n where n.company_id = p.company_id and n.supersedes_id = p.id)
                      and (p.permit_required = 'no' or (p.permit_required = 'yes' and p.status = 'completed'))) then
      raise exception 'permit_final_not_passed: Permit: final inspection not passed' using errcode = 'RT409';
    end if;
  end if;

  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function completion_record_guard() from public;

create function closeout_document_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  d jsonb;
  head uuid;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin renders a closeout document' using errcode = 'insufficient_privilege';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('closeout:' || new.project_id::text, 0));
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a closeout document belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if new.project_id <> a.project_id then
    raise exception 'a closeout document is for its agreement''s project' using errcode = 'check_violation';
  end if;
  if a.state <> 'executed' then
    raise exception 'not_executed: a closeout document is written on an executed agreement' using errcode = 'RT409';
  end if;
  if new.contract_version_id is distinct from agreement_contract_version(a.company_id, a.id) then
    raise exception 'contract_version_moved: the contract changed since this document was prepared' using errcode = 'RT409';
  end if;
  if new.kind = 'completion_certificate' and not exists (
    select 1 from completion_record c where c.company_id = new.company_id and c.project_id = new.project_id and c.kind = 'physical'
  ) then
    raise exception 'physical_missing: the certificate waits for physical completion' using errcode = 'RT409';
  end if;
  if new.number is not null then
    raise exception 'document numbers wait for NUM-1''s format; number stays empty with its reason' using errcode = 'insufficient_privilege';
  end if;
  begin
    d := new.canonical_json::jsonb;
  exception when others then
    raise exception 'the stored document is not JSON' using errcode = 'check_violation';
  end;
  if jsonb_typeof(d) <> 'object' or d ->> 'schema' is distinct from new.schema or d -> 'number' is distinct from 'null'::jsonb then
    raise exception 'the stored schema and number are the ones the database computes' using errcode = 'insufficient_privilege';
  end if;
  -- No number is assumed: a warranty is not stored while its labor years are not a number (A12a).
  if new.kind = 'warranty' and jsonb_typeof(d -> 'laborYears') is distinct from 'number' then
    raise exception 'labor_years_not_set: Warranty: labor years not set' using errcode = 'RT409';
  end if;
  -- The 018 backstop, word for word: nothing internal prints on a customer document, owner text included.
  if new.canonical_json ~ ('"(labor|unitPrice|extended|materials|directCost|overhead|margin|floor|impliedMargin|impliedMarginNetOfExcise'
                          '|excise|overheadOverride|overheadPct|marginPct|laborOverrides|steepAddOns|floorCheck|priceEventIds'
                          '|reference|capabilityMode|capability_mode|mode)"[[:space:]]*:')
     or new.canonical_json ~* 'simulated'
     or new.canonical_json ~ '(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-[0-9]' then
    raise exception 'internal_figure: a customer document carries no cost, margin, reference, mode, constant ID or the word "simulated" anywhere (owner text included)'
      using errcode = 'insufficient_privilege';
  end if;
  select x.id into head from closeout_document x
   where x.company_id = new.company_id and x.project_id = new.project_id and x.kind = new.kind
     and not exists (select 1 from closeout_document n where n.company_id = x.company_id and n.supersedes_id = x.id);
  if new.supersedes_id is distinct from head then
    raise exception 'document_moved: this document was replaced since it was read' using errcode = 'RT409';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function closeout_document_guard() from public;

create function warranty_record_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  doc uuid;
  head uuid;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin records warranty facts' using errcode = 'insufficient_privilege';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('closeout:' || new.project_id::text, 0));
  if new.labor_years is distinct from (select c.labor_warranty_years from company c where c.id = new.company_id) then
    raise exception 'the labor warranty years are the company setting, copied as it stands (null when unset)' using errcode = 'insufficient_privilege';
  end if;
  foreach doc in array array[new.shift_code_document_id, new.receipt_document_id, new.registration_document_id] loop
    if doc is not null and not exists (
      select 1 from job_document j where j.company_id = new.company_id and j.id = doc and j.project_id = new.project_id
    ) then
      raise exception 'a warranty document is a document of the same project' using errcode = 'check_violation';
    end if;
  end loop;
  select x.id into head from warranty_record x
   where x.company_id = new.company_id and x.project_id = new.project_id
     and not exists (select 1 from warranty_record n where n.company_id = x.company_id and n.supersedes_id = x.id);
  if new.supersedes_id is distinct from head then
    raise exception 'warranty_moved: the warranty facts changed since they were read' using errcode = 'RT409';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function warranty_record_guard() from public;

-- A callback is work on the original contract. Its own trigger, apart from estimate_version_guard.
create function estimate_version_callback_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if exists (select 1 from project p where p.company_id = new.company_id and p.id = new.project_id and p.callback_of_project_id is not null) then
    raise exception 'callback_no_charge: a callback is work on the original contract; it has no quote' using errcode = 'RT409';
  end if;
  return new;
end
$$;
revoke all on function estimate_version_callback_guard() from public;
create trigger estimate_version_callback_guard before insert on estimate_version for each row execute function estimate_version_callback_guard();

-- Accepting a change takes the closeout lock close takes, and is refused on a closed job (A12a round 2): otherwise a change accepted
-- while the job closes could leave a closed job on a contract nobody closed. Its name sorts after the 026 accept guard.
create function estimate_version_change_closed_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('closeout:' || new.project_id::text, 0));
  if exists (select 1 from completion_record c where c.company_id = new.company_id and c.project_id = new.project_id and c.kind = 'closed') then
    raise exception 'job_closed: the job is closed; a change cannot be accepted on it' using errcode = 'RT409';
  end if;
  return new;
end
$$;
revoke all on function estimate_version_change_closed_guard() from public;
create trigger estimate_version_change_closed_guard before update on estimate_version for each row
  when (new.state = 'accepted' and old.state <> 'accepted' and old.amends_id is not null) execute function estimate_version_change_closed_guard();

create function project_callback_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  o project%rowtype;
  a agreement%rowtype;
begin
  if tg_op = 'UPDATE' then
    if (new.callback_of_project_id, new.callback_of_version_id) is distinct from (old.callback_of_project_id, old.callback_of_version_id) then
      raise exception 'a callback''s original never changes' using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;
  if new.callback_of_project_id is null then
    return new;
  end if;
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin opens a callback' using errcode = 'insufficient_privilege';
  end if;
  select * into o from project x where x.company_id = new.company_id and x.id = new.callback_of_project_id;
  if not found or o.property_id <> new.property_id then
    raise exception 'a callback is on the same property as its original, in the same company' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from completion_record c where c.company_id = o.company_id and c.project_id = o.id and c.kind = 'physical') then
    raise exception 'callback_needs_completion: the original job is not physically complete' using errcode = 'RT409';
  end if;
  select * into a from agreement x where x.company_id = o.company_id and x.project_id = o.id and x.state = 'executed'
   order by x.executed_at desc limit 1;
  if not found or new.callback_of_version_id is distinct from agreement_contract_version(a.company_id, a.id) then
    raise exception 'contract_version_moved: the original''s contract changed since it was read' using errcode = 'RT409';
  end if;
  return new;
end
$$;
revoke all on function project_callback_guard() from public;
create trigger project_callback_guard before insert or update on project for each row execute function project_callback_guard();

-- ---------- row-level security, grants and triggers for the append-only tables ----------
do $$
declare t text;
begin
  foreach t in array array['punch_item', 'closeout_check', 'completion_record', 'closeout_document', 'warranty_record'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
    execute format('grant select, insert on %I to rooftec_app', t);
    execute format('create trigger %I before insert on %I for each row execute function %I()', t || '_guard', t, t || '_guard');
    execute format('create trigger %I before update or delete on %I for each row execute function append_only()', t || '_append_only', t);
    execute format('create trigger %I before truncate on %I for each statement execute function append_only()', t || '_no_truncate', t);
    if t = 'closeout_document' then
      execute format('create trigger %I after insert on %I for each row execute function audit_row_except(%L, %L)', t || '_audit', t, 'pdf', 'canonical_json');
    else
      execute format('create trigger %I after insert on %I for each row execute function audit_row()', t || '_audit', t);
    end if;
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t);
  end loop;
end
$$;
