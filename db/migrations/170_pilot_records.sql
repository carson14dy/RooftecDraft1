-- A48a part 2: the three pilot records the Reports board draws (plan A48a; T17): the paperwork fix log, the baseline and the review results.
-- All three are append-only, as material_receipt (123): a row is never changed or deleted; a correction is a new row.
--   paperwork_fix        one row per manual fix to a Rooftec-signed document: the job, the document it fixed (kind, id and label as the job's
--                        document list gave them when the line was written), what was fixed (1 to 300), the minutes it took (1 to 999).
--                        A withdrawal is a row of the same table naming the line it withdraws (withdraws_id) with a reason (1 to 300), so
--                        the log, its history and its export stay in one table and one ordering; a withdrawn line leaves the count and the
--                        list in the read, never the table. A line is withdrawn at most once (a unique index) and a withdrawal is not itself withdrawn.
--   pilot_baseline       one row per entry of the five baseline measures (each a whole number 0 to 9999); the current baseline is the latest row.
--   pilot_review_result  one row per recorded result of one of the five exit-review figures; the current result per figure is its latest row.
-- Who: an active Owner/Admin writes. The document reference is checked by the route against the job's document list (the list is built from many
-- tables), not here; this guard checks the job belongs to the company, is not deleted, and the withdrawal rules.
-- seq orders rows: created_at is the transaction's start, so two rows of one transaction would tie.

create table paperwork_fix (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  company_id uuid not null references company (id),
  project_id uuid not null,
  withdraws_id uuid,
  document_kind text check (document_kind is null or length(document_kind) between 1 and 60),
  document_id uuid,
  document_label text check (document_label is null or length(document_label) between 1 and 300),
  what text check (what is null or length(what) between 1 and 300),
  minutes integer check (minutes is null or minutes between 1 and 999),
  reason text check (reason is null or length(reason) between 1 and 300),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, withdraws_id) references paperwork_fix (company_id, id),
  -- a line has its document, text and minutes and no reason; a withdrawal has a reason and none of those
  constraint line_or_withdrawal check (
    (withdraws_id is null and document_kind is not null and document_id is not null and document_label is not null and what is not null and minutes is not null and reason is null)
    or (withdraws_id is not null and reason is not null and document_kind is null and document_id is null and document_label is null and what is null and minutes is null))
);
create index paperwork_fix_project_idx on paperwork_fix (company_id, project_id);
create unique index paperwork_fix_withdrawn_once on paperwork_fix (company_id, withdraws_id) where withdraws_id is not null;

create table pilot_baseline (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  company_id uuid not null references company (id),
  fixes integer not null check (fixes between 0 and 9999),
  arrive_minutes integer not null check (arrive_minutes between 0 and 9999),
  roof_minutes integer not null check (roof_minutes between 0 and 9999),
  office_minutes integer not null check (office_minutes between 0 and 9999),
  photos_documents integer not null check (photos_documents between 0 and 9999),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key)
);

create table pilot_review_result (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  company_id uuid not null references company (id),
  figure text not null check (figure in ('wipe', 'restore', 'export', 'unaided', 'teachback')),
  result text not null check (result in ('passed', 'not_passed')),
  checked_on date not null,
  checked_by_name text not null check (length(checked_by_name) between 1 and 120),
  note text check (note is null or length(note) <= 500),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key)
);

create function pilot_record_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  w paperwork_fix%rowtype;
  zone text;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin writes a pilot record' using errcode = 'insufficient_privilege';
  end if;
  if tg_table_name = 'paperwork_fix' then
    if not exists (select 1 from project p where p.company_id = new.company_id and p.id = new.project_id and p.deleted_at is null) then
      raise exception 'a paperwork fix belongs to a job of its own company' using errcode = 'foreign_key_violation';
    end if;
    if new.withdraws_id is not null then
      select * into w from paperwork_fix x where x.company_id = new.company_id and x.id = new.withdraws_id;
      if not found then
        raise exception 'a withdrawal names a fix line of its own company' using errcode = 'foreign_key_violation';
      end if;
      if w.withdraws_id is not null then
        raise exception 'a withdrawal cannot be withdrawn' using errcode = 'check_violation';
      end if;
      if w.project_id is distinct from new.project_id then
        raise exception 'a withdrawal is on the job of the line it withdraws' using errcode = 'check_violation';
      end if;
      if exists (select 1 from paperwork_fix x where x.company_id = new.company_id and x.withdraws_id = new.withdraws_id) then
        raise exception 'a fix line is withdrawn at most once' using errcode = 'unique_violation';
      end if;
    end if;
  elsif tg_table_name = 'pilot_review_result' then
    select c.time_zone into zone from company c where c.id = new.company_id;
    if new.checked_on > (now() at time zone coalesce(zone, 'UTC'))::date then
      raise exception 'a review result is not dated after today' using errcode = 'check_violation';
    end if;
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function pilot_record_guard() from public;

do $$
declare t text;
begin
  foreach t in array array['paperwork_fix', 'pilot_baseline', 'pilot_review_result'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
    execute format('grant select, insert on %I to rooftec_app', t);
    execute format('create trigger %I before insert on %I for each row execute function pilot_record_guard()', t || '_guard', t);
    execute format('create trigger %I before update or delete on %I for each row execute function append_only()', t || '_append_only', t);
    execute format('create trigger %I before truncate on %I for each statement execute function append_only()', t || '_no_truncate', t);
    execute format('create trigger %I after insert on %I for each row execute function audit_row()', t || '_audit', t);
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t);
  end loop;
end
$$;
