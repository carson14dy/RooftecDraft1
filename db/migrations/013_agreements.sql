-- 013: agreements, signatures, cancellation clocks and the order hold (T13, P04; S24, S31, S32, S49, C12, CG4,
-- invariants 2, 3, 9 and 10), and the signed link context the customer's public link runs under.
--
-- Rules this file sets up (T13 plan section 4 and its F12 addendum):
--   * PUBLIC may no longer create temporary tables here (F12 escape-6): a session's temporary schema is searched
--     before public, so request SQL could stand its own membership, pg_class or signed_link in for the guards' reads.
--     Every function T13 creates or replaces pins its search path; 014 pins every older one.
--   * the request context names a company and exactly one of a user or a link, each signed by the server under its
--     own framing (app_request_context()). Request SQL in a user's session can learn a link id but never act as it;
--     a link session can never become a user, another link or another company.
--   * an audit row names its actor: the signed user, or the signed link (actor_link_id), never another.
--   * an agreement binds one quote version, that version's customer document hash, the rules pack (version and
--     SHA-256), the contract and the notice. Owner/Admin's prepare is its approval. Its bindings never change; it
--     moves only approved -> executed -> cancelled, or approved -> voided, and records the oral notice and the hold
--     release once each. Cancelled and voided are final.
--   * only manual or live signature evidence counts. The signing page is simulated until counsel approves it, so a
--     signing-page row is always simulated and never executes anything (CG4, invariant 10).
--   * execution writes, in one transaction: the execution record, the SD, FTC and hold clocks, and a queued executed
--     copy for every signer (invariant 9); executed_at is the database time of that transaction.
--   * the clocks' business-day walk lives in the domain (rules pack data); the database checks each clock row
--     against its own recorded walk, the agreement's start, and the pack its agreement froze, and resolves local
--     midnight in SQL so daylight saving is PostgreSQL's tzdata.
--   * the actor and time columns are set by the triggers, never by the request; nothing here is deleted or truncated;
--     the runtime role may update only the columns a move names.
-- Errors: 42501 for what is never allowed, RT409 "<code>: <text>" for a conflict with the current state (the API
-- answers 409 with that code), 23514 for a value that is not allowed, 23503 for a reference outside the company.

-- ---------- F12 escape-6: no temporary tables for PUBLIC (server/db-logins.ts re-asserts it at every start) ----------
do $$ begin execute format('revoke temporary on database %I from public', current_database()); end $$;

-- ---------- the signed request context: a company and exactly one of a user or a link ----------
-- The only place a tag is checked. A user's message is 011's, byte for byte; a link's starts "link/1|", which no user
-- message can start with (a user message starts with a uuid's hex digits). Pid and transaction start bind a tag to one
-- transaction on one connection. Unsigned settings are trusted only on the owner's own sessions.
create function app_request_context(out company_id uuid, out user_id text, out link_id uuid)
  language plpgsql stable security definer set search_path = public, pg_temp
  as $$
declare
  v_company text := nullif(current_setting('app.company_id', true), '');
  v_user text := nullif(current_setting('app.user_id', true), '');
  v_link text := nullif(current_setting('app.link_id', true), '');
  v_tag text := nullif(current_setting('app.tenant_tag', true), '');
  v_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  v_message text;
  v_expected text;
begin
  if v_tag is null then
    if pg_has_role(session_user, current_user, 'MEMBER') then
      company_id := v_company::uuid;
      user_id := v_user;
      link_id := v_link::uuid;
      return;
    end if;
    raise exception 'the tenant context is not signed (F12 review)' using errcode = 'insufficient_privilege';
  end if;
  -- Checked before any cast, so a user session that sets app.link_id to anything is refused here.
  if v_company is null or (v_user is null) = (v_link is null) then
    raise exception 'the tenant context names a company and exactly one of a user or a link (T13)' using errcode = 'insufficient_privilege';
  end if;
  -- A malformed id is a refusal, not a cast error.
  if v_company !~ v_uuid or (v_link is not null and v_link !~ v_uuid) then
    raise exception 'the tenant context names a malformed id (T13)' using errcode = 'insufficient_privilege';
  end if;
  v_message := v_company::uuid::text || '|' || pg_backend_pid()::text || '|'
               || ((extract(epoch from transaction_timestamp()) * 1000000)::bigint)::text || '|';
  if v_user is not null then
    v_message := v_message || v_user;
  else
    v_message := 'link/1|' || v_message || v_link::uuid::text;
  end if;
  select encode(sha256(k.outer_pad || sha256(k.inner_pad || convert_to(v_message, 'UTF8'))), 'hex')
    into v_expected from tenant_key k;
  if v_expected is null or v_expected <> v_tag then
    raise exception 'the tenant context does not match its signature (F12 review)' using errcode = 'insufficient_privilege';
  end if;
  company_id := v_company::uuid;
  user_id := v_user;
  link_id := v_link::uuid;
end
$$;
revoke all on function app_request_context() from public;
grant execute on function app_request_context() to rooftec_app;

-- 011's function, now through the one verifier: the same OUT parameters and attributes, so app_company_id(),
-- app_user_id() and every policy keep working. In a link session app_user_id() is null.
create or replace function app_tenant_context(out company_id uuid, out user_id text)
  language sql stable security definer set search_path = public, pg_temp
  as $$ select r.company_id, r.user_id from app_request_context() r $$;

-- The signed link of this transaction, or null in a user's session.
create function app_link_id() returns uuid
  language sql stable set search_path = public, pg_temp
  as $$ select link_id from app_request_context() $$;
grant execute on function app_link_id() to rooftec_app;

-- ---------- audit: a row names its user or its link (never both), from the signed context ----------
alter table audit_event add column actor_link_id uuid,
  add constraint audit_event_one_actor check (actor_user_id is null or actor_link_id is null);

create or replace function audit_row() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  row_json jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  verb text := lower(tg_op);
  ctx record;
begin
  select r.user_id, r.link_id into ctx from app_request_context() r;
  if tg_op = 'UPDATE' and tg_table_name = 'membership'
     and (to_jsonb(old) ->> 'role') is distinct from (to_jsonb(new) ->> 'role') then
    verb := 'role_change';
  end if;
  insert into audit_event (company_id, actor_user_id, actor_link_id, action, table_name, record_id, before, after)
  values (
    coalesce((row_json ->> 'company_id')::uuid, (row_json ->> 'id')::uuid),
    ctx.user_id,
    ctx.link_id,
    verb,
    tg_table_name,
    row_json ->> 'id',
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return null;
end
$$;

create or replace function audit_row_except() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  row_json jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  ctx record;
begin
  select r.user_id, r.link_id into ctx from app_request_context() r;
  insert into audit_event (company_id, actor_user_id, actor_link_id, action, table_name, record_id, before, after)
  values (
    (row_json ->> 'company_id')::uuid,
    ctx.user_id,
    ctx.link_id,
    lower(tg_op),
    tg_table_name,
    row_json ->> 'id',
    case when tg_op <> 'INSERT' then to_jsonb(old) - tg_argv end,
    case when tg_op <> 'DELETE' then to_jsonb(new) - tg_argv end
  );
  return null;
end
$$;

-- Any row link-session SQL could forge names its own link; a user session's names its user.
create or replace function audit_event_actor() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  ctx record;
begin
  select r.user_id, r.link_id into ctx from app_request_context() r;
  if new.actor_user_id is distinct from ctx.user_id or new.actor_link_id is distinct from ctx.link_id then
    raise exception 'an audit row names the acting user or link of this context, not another' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;

-- ---------- the company's identity block (S49) ----------
-- Null prints "not set". The company's existing grant and revision cover the new columns. Only documents rendered
-- after a change use it; stored documents never change.
alter table company
  add column legal_name text check (legal_name is null or (length(legal_name) between 1 and 200 and length(trim(legal_name)) > 0)),
  add column legal_address text check (legal_address is null or (length(legal_address) between 1 and 200 and length(trim(legal_address)) > 0)),
  add column city_license_no text check (city_license_no is null or (length(city_license_no) between 1 and 200 and length(trim(city_license_no)) > 0)),
  add column excise_license_no text check (excise_license_no is null or (length(excise_license_no) between 1 and 200 and length(trim(excise_license_no)) > 0));

-- The company record prints on the contract and the notice (the address a cancellation is mailed to), and its time zone
-- runs the clocks: only an active Owner/Admin changes it (permissions.md, company configuration; review F4). A contact
-- point's consent flags decide whether an SMS or email may go (CG5): only Owner/Admin changes them after the point is
-- recorded. The owner's own sessions (migrations, the CLI) are not checked, as membership_guard.
create function company_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if not is_active_member(old.id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin changes the company record' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger company_guard before update on company for each row execute function company_guard();

create function contact_point_consent_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if (new.consent_call, new.consent_text, new.consent_email) is distinct from (old.consent_call, old.consent_text, old.consent_email)
     and not is_active_member(old.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin changes a contact point''s consent' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger contact_point_consent_guard before update on contact_point for each row execute function contact_point_consent_guard();

-- ---------- enums ----------
-- Stored agreement states; "sent", "partially signed" and "superseded" are derived on read.
create type agreement_state as enum ('approved', 'executed', 'cancelled', 'voided');
create type agreement_paper as enum ('rooftec_pdf', 'other_paper');              -- D20/R1: the document of record
create type owner_check_source as enum ('county_record', 'deed', 'owner_statement');  -- C12
create type signer_relationship as enum ('owner', 'co_owner', 'tenant', 'other_non_owner');
create type signature_method as enum ('pdf_returned', 'paper_in_person', 'signing_page');
create type deadline_kind as enum ('sd_signing', 'ftc', 'hold', 'refund');
create type hold_release_kind as enum ('computed_time', 'owner_override');
create type cancellation_method as enum ('mail', 'hand_delivery', 'email', 'other');

-- ---------- helpers ----------
-- The instant a local day ends (the midnight starting the next day) in a time zone: PostgreSQL's tzdata resolves
-- daylight saving, so no code holds a zone table.
create function local_midnight_after(p_day date, p_tz text) returns timestamptz
  language sql stable set search_path = public, pg_temp
  as $$ select ((p_day + 1)::timestamp at time zone p_tz) $$;

-- F-A (Carson-delegated, 2026-11-07): once a version of a project is accepted, no other version of it is prepared,
-- approved, issued, contracted, queued, handed off, sent or signed through a link; changes go through a change order
-- (T15), and a cancelled agreement does not lift this. Every database check of the rule calls this one function (the
-- server's checks call it too), so a later rule changes only its body. It runs as its caller, under row-level security.
-- p_except is the version asking (null: any accepted version counts).
create function project_has_accepted_version(p_company uuid, p_project uuid, p_except uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$ select exists (select 1 from estimate_version a
                        where a.company_id = p_company and a.project_id = p_project and a.state = 'accepted' and a.id is distinct from p_except) $$;
revoke all on function project_has_accepted_version(uuid, uuid, uuid) from public;
grant execute on function project_has_accepted_version(uuid, uuid, uuid) to rooftec_app;

-- ---------- agreement ----------
create table agreement (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  option_id uuid not null,                                   -- the version's option, for the quote-chain locks
  version_id uuid not null,
  version_number integer not null check (version_number between 1 and 100),

  -- frozen bindings
  quote_document_sha256 text not null check (quote_document_sha256 ~ '^[0-9a-f]{64}$'),
  rules_pack_version text not null check (length(trim(rules_pack_version)) between 1 and 100),
  rules_pack_sha256 text not null check (rules_pack_sha256 ~ '^[0-9a-f]{64}$'),
  rules_pack_counsel text not null check (rules_pack_counsel in ('pending counsel', 'signed')),
  time_zone text not null check (length(trim(time_zone)) between 1 and 100),  -- the pack's CLK-1
  paper_of_record agreement_paper not null,
  owner_check_source owner_check_source,
  owner_checked_on date,
  contract_sha256 text not null check (contract_sha256 ~ '^[0-9a-f]{64}$'),
  notice_sha256 text not null check (notice_sha256 ~ '^[0-9a-f]{64}$'),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),

  -- state and approval
  state agreement_state not null default 'approved',
  approved_by text not null references auth_user ("id"),
  approved_at timestamptz not null default now(),
  created_xact bigint not null,

  -- the oral notice of the right to cancel (S24): given by a member, recorded by Owner/Admin
  oral_notice_at timestamptz,
  oral_notice_by text references auth_user ("id"),
  oral_notice_recorded_by text references auth_user ("id"),
  oral_notice_recorded_at timestamptz,

  -- execution: the countersignature, at the database time of the executing transaction
  executed_at timestamptz,
  executed_by text references auth_user ("id"),
  executed_xact bigint,
  execution_key text check (execution_key is null or length(execution_key) between 8 and 200),
  acceptance_evidence_id uuid,

  -- the order hold's release (S32; "conversion to a job", S24)
  hold_released_at timestamptz,
  hold_release_kind hold_release_kind,
  hold_override_reason text,
  hold_released_by text references auth_user ("id"),
  work_commenced_at timestamptz,

  -- cancellation: the customer's stated times, and the refund day (CLK-8)
  cancellation_sent_at timestamptz,
  cancellation_received_at timestamptz,
  cancellation_method cancellation_method,
  cancellation_note text check (cancellation_note is null or length(trim(cancellation_note)) between 1 and 500),
  cancellation_file_id uuid,
  refund_due_by date,
  cancelled_by text references auth_user ("id"),
  cancelled_at timestamptz,
  cancelled_xact bigint,

  -- void
  void_reason text,
  voided_by text references auth_user ("id"),
  voided_at timestamptz,

  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, execution_key),
  foreign key (company_id, project_id, option_id) references estimate_option (company_id, project_id, id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, version_id) references estimate_version (company_id, id),
  foreign key (company_id, acceptance_evidence_id) references evidence (company_id, id),

  constraint owner_check_pair check ((owner_check_source is null) = (owner_checked_on is null)),
  constraint oral_notice_fields check (
    (oral_notice_at is null) = (oral_notice_by is null)
    and (oral_notice_at is null) = (oral_notice_recorded_by is null)
    and (oral_notice_at is null) = (oral_notice_recorded_at is null)),
  constraint executed_fields check (
    (state in ('executed', 'cancelled')) = (executed_at is not null and executed_by is not null and executed_xact is not null
                                            and execution_key is not null and acceptance_evidence_id is not null)
    and (state in ('executed', 'cancelled') or (executed_at is null and executed_by is null and executed_xact is null
                                                and execution_key is null and acceptance_evidence_id is null))),
  constraint cancelled_fields check (
    (state = 'cancelled') = (cancelled_by is not null and cancelled_at is not null and cancelled_xact is not null
                             and cancellation_sent_at is not null and cancellation_received_at is not null and cancellation_method is not null)
    and (state = 'cancelled' or (cancelled_by is null and cancelled_at is null and cancelled_xact is null and cancellation_sent_at is null
                                 and cancellation_received_at is null and cancellation_method is null and cancellation_note is null
                                 and cancellation_file_id is null and refund_due_by is null))),
  constraint voided_fields check (
    (state = 'voided') = (voided_by is not null and voided_at is not null and length(trim(coalesce(void_reason, ''))) between 1 and 500)
    and (state = 'voided' or (voided_by is null and voided_at is null and void_reason is null))),
  constraint hold_fields check (
    (hold_released_at is null) = (hold_release_kind is null)
    and (hold_released_at is null) = (hold_released_by is null)
    and (hold_released_at is null) = (work_commenced_at is null)
    and (hold_release_kind is distinct from 'owner_override' or length(trim(coalesce(hold_override_reason, ''))) between 1 and 500)
    and (hold_release_kind = 'owner_override' or hold_override_reason is null)
    and (hold_released_at is null or state in ('executed', 'cancelled')))
);
-- One live agreement per version; one executed agreement per project.
create unique index agreement_one_live_per_version on agreement (company_id, version_id) where state <> 'voided';
create unique index agreement_one_executed_per_project on agreement (company_id, project_id) where state = 'executed';
create index agreement_project_idx on agreement (company_id, project_id);

-- The agreement's guard. Its name sorts before agreement_revision, so it sees the row before bump_revision moves it.
create function agreement_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  lifecycle constant text[] := array['state', 'oral_notice_at', 'oral_notice_by', 'oral_notice_recorded_by', 'oral_notice_recorded_at',
    'executed_at', 'executed_by', 'executed_xact', 'execution_key', 'acceptance_evidence_id', 'hold_released_at', 'hold_release_kind',
    'hold_override_reason', 'hold_released_by', 'work_commenced_at', 'cancellation_sent_at', 'cancellation_received_at',
    'cancellation_method', 'cancellation_note', 'cancellation_file_id', 'refund_due_by', 'cancelled_by', 'cancelled_at', 'cancelled_xact',
    'void_reason', 'voided_by', 'voided_at', 'revision', 'updated_at'];
  allowed text[];
  v_move text;
  ver estimate_version%rowtype;
  co company%rowtype;
  v_sd timestamptz;
  v_ftc timestamptz;
  v_hold timestamptz;
begin
  if tg_op = 'DELETE' then
    raise exception 'agreement % is never deleted; void it', old.id using errcode = 'insufficient_privilege';
  end if;

  if tg_op = 'INSERT' then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin prepares, and so approves, an agreement' using errcode = 'insufficient_privilege';
    end if;
    if new.state <> 'approved' or exists (select 1 from jsonb_each(to_jsonb(new)) e
                                           where e.key = any (lifecycle) and e.key not in ('state', 'revision', 'updated_at')
                                             and e.value <> 'null'::jsonb) then
      raise exception 'an agreement starts approved, with no notice, execution, release, cancellation or void' using errcode = 'insufficient_privilege';
    end if;
    select * into ver from estimate_version v where v.company_id = new.company_id and v.id = new.version_id;
    if not found then
      raise exception 'an agreement binds a quote version in its own company' using errcode = 'foreign_key_violation';
    end if;
    -- The quote-chain locks, then the version again: every check below sees every move committed before it.
    perform lock_quote_chain(ver.project_id, ver.option_id);
    select * into ver from estimate_version v where v.company_id = new.company_id and v.id = new.version_id;
    if new.project_id is distinct from ver.project_id or new.option_id is distinct from ver.option_id or new.version_number is distinct from ver.number then
      raise exception 'an agreement names its version''s project, option and number' using errcode = 'check_violation';
    end if;
    if ver.state not in ('approved', 'issued', 'accepted') then
      raise exception 'version_closed: quote version % is %; only an approved, issued or accepted version gets an agreement', ver.number, ver.state
        using errcode = 'RT409';
    end if;
    if exists (select 1 from estimate_version s where s.company_id = ver.company_id and s.supersedes_id = ver.id) then
      raise exception 'superseded: a newer version of this option exists' using errcode = 'RT409';
    end if;
    if project_has_accepted_version(ver.company_id, ver.project_id, ver.id) then
      raise exception 'version_accepted: another version of this project is accepted; changes go through a change order (T15)' using errcode = 'RT409';
    end if;
    if new.quote_document_sha256 is distinct from ver.document_sha256 then
      raise exception 'document_mismatch: an agreement binds its version''s customer document' using errcode = 'RT409';
    end if;
    select * into co from company c where c.id = new.company_id;
    if co.time_zone is distinct from new.time_zone then
      raise exception 'time_zone_mismatch: the company time zone (%) is not the rules pack''s (%) (CLK-1)', co.time_zone, new.time_zone
        using errcode = 'RT409';
    end if;
    if co.legal_name is null or co.legal_address is null then
      raise exception 'required_fields: the company''s legal name and address are not set (S49); the notice must give them' using errcode = 'RT409';
    end if;
    if ver.state <> 'accepted' and ver.valid_until is not null and (now() at time zone co.time_zone)::date > ver.valid_until then
      raise exception 'expired: the price was valid until %', ver.valid_until using errcode = 'RT409';
    end if;
    new.approved_by := app_user_id();
    new.approved_at := now();
    new.created_xact := current_xact();
    new.created_at := now();
    new.updated_at := now();
    new.revision := 1;
    return new;
  end if;

  -- UPDATE
  if (to_jsonb(new) - lifecycle) is distinct from (to_jsonb(old) - lifecycle) then
    raise exception 'agreement % is frozen: its bindings never change (invariant 2)', old.id using errcode = 'insufficient_privilege';
  end if;
  if old.state in ('cancelled', 'voided') then
    raise exception 'agreement % is %, which is final', old.id, old.state using errcode = 'insufficient_privilege';
  end if;
  if new.state = old.state then
    if new.oral_notice_at is distinct from old.oral_notice_at or new.oral_notice_by is distinct from old.oral_notice_by then
      v_move := 'oral_notice';
    elsif new.hold_release_kind is distinct from old.hold_release_kind or new.hold_override_reason is distinct from old.hold_override_reason then
      v_move := 'hold_release';
    else
      raise exception 'conflict: an agreement changes only by a recorded move' using errcode = 'RT409';
    end if;
  elsif old.state = 'approved' and new.state = 'executed' then
    v_move := 'execute';
  elsif old.state = 'executed' and new.state = 'cancelled' then
    v_move := 'cancel';
  elsif old.state = 'approved' and new.state = 'voided' then
    v_move := 'void';
  else
    raise exception 'conflict: an % agreement cannot become %', old.state, new.state using errcode = 'RT409';
  end if;
  allowed := case v_move
    when 'oral_notice' then array['oral_notice_at', 'oral_notice_by', 'oral_notice_recorded_by', 'oral_notice_recorded_at']
    when 'hold_release' then array['hold_released_at', 'hold_release_kind', 'hold_override_reason', 'hold_released_by', 'work_commenced_at']
    when 'execute' then array['state', 'executed_at', 'executed_by', 'executed_xact', 'execution_key', 'acceptance_evidence_id']
    when 'cancel' then array['state', 'cancellation_sent_at', 'cancellation_received_at', 'cancellation_method', 'cancellation_note',
                             'cancellation_file_id', 'refund_due_by', 'cancelled_by', 'cancelled_at', 'cancelled_xact']
    else array['state', 'void_reason', 'voided_by', 'voided_at'] end;
  if (to_jsonb(new) - allowed - array['revision', 'updated_at']) is distinct from (to_jsonb(old) - allowed - array['revision', 'updated_at']) then
    raise exception 'an agreement''s % changes only its own fields', replace(v_move, '_', ' ') using errcode = 'insufficient_privilege';
  end if;
  if not is_active_member(old.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin records an agreement''s %', replace(v_move, '_', ' ') using errcode = 'insufficient_privilege';
  end if;

  if v_move = 'oral_notice' then
    if old.oral_notice_at is not null then
      raise exception 'already_recorded: the oral notice is recorded once' using errcode = 'RT409';
    end if;
    if new.oral_notice_at is null or new.oral_notice_by is null then
      raise exception 'the oral notice names when it was given and by whom' using errcode = 'check_violation';
    end if;
    if new.oral_notice_at > now() then
      raise exception 'the oral notice cannot be in the future' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from membership m where m.company_id = old.company_id and m.user_id = new.oral_notice_by and m.revoked_at is null) then
      raise exception 'the oral notice is given by an active member of the company' using errcode = 'check_violation';
    end if;
    new.oral_notice_recorded_by := app_user_id();
    new.oral_notice_recorded_at := now();

  elsif v_move = 'execute' then
    perform lock_quote_chain(old.project_id, old.option_id);
    if not exists (select 1 from agreement_signer s where s.company_id = old.company_id and s.agreement_id = old.id)
       or exists (select 1 from agreement_signer s where s.company_id = old.company_id and s.agreement_id = old.id
                   and not exists (select 1 from agreement_signature g
                                    where g.company_id = s.company_id and g.agreement_id = s.agreement_id
                                      and g.project_contact_id = s.project_contact_id and g.capability_mode in ('manual', 'live'))) then
      raise exception 'every signer needs manual or live signature evidence; a simulated signature never executes an agreement (invariant 10)'
        using errcode = 'insufficient_privilege';
    end if;
    select * into ver from estimate_version v where v.company_id = old.company_id and v.id = old.version_id;
    if ver.state <> 'accepted' or new.acceptance_evidence_id is distinct from ver.accepted_evidence_id then
      raise exception 'execution names its version''s acceptance evidence, once the version is accepted' using errcode = 'insufficient_privilege';
    end if;
    if not exists (select 1 from agreement_document d where d.company_id = old.company_id and d.agreement_id = old.id
                    and d.kind = 'execution_record' and d.created_xact = current_xact()) then
      raise exception 'execution stores the execution record rendered in the executing transaction' using errcode = 'insufficient_privilege';
    end if;
    new.executed_at := now();
    new.executed_by := app_user_id();
    new.executed_xact := current_xact();

  elsif v_move = 'hold_release' then
    if old.hold_released_at is not null then
      raise exception 'already_released: the hold is released once' using errcode = 'RT409';
    end if;
    if old.state <> 'executed' then
      raise exception 'not_executed: only an executed agreement''s hold is released' using errcode = 'RT409';
    end if;
    -- S24/P1: the oral notice recorded, with its actor, before executed_at: both the stated time and the time it was
    -- entered (a notice entered after execution with an earlier stated time never counts; review F5).
    if old.oral_notice_at is null or old.oral_notice_at > old.executed_at or old.oral_notice_recorded_at > old.executed_at then
      raise exception 'oral_notice_missing: the oral notice of the right to cancel was not recorded at or before execution (S24)' using errcode = 'RT409';
    end if;
    if exists (select 1 from agreement_signature g where g.company_id = old.company_id and g.agreement_id = old.id
                and g.capability_mode in ('manual', 'live') and g.notice_acknowledged_at is null) then
      raise exception 'acknowledgment_missing: a signer''s acknowledgment of the notice is not recorded (S24)' using errcode = 'RT409';
    end if;
    select k.due_at into v_sd from deadline_clock k where k.company_id = old.company_id and k.agreement_id = old.id and k.kind = 'sd_signing';
    select k.due_at into v_ftc from deadline_clock k where k.company_id = old.company_id and k.agreement_id = old.id and k.kind = 'ftc';
    select k.due_at into v_hold from deadline_clock k where k.company_id = old.company_id and k.agreement_id = old.id and k.kind = 'hold';
    if new.hold_release_kind = 'computed_time' then
      if v_hold is null then
        raise exception 'release_unknown: the release time is unknown (mail grace, CLK-6, is not set, or a window is unknown)' using errcode = 'RT409';
      end if;
      if v_hold > now() then
        raise exception 'held_until: orders are held until the computed release time' using errcode = 'RT409';
      end if;
    elsif new.hold_release_kind = 'owner_override' then
      -- The override bridges only the unset mail grace: it never shortens a cancellation window as the stored rows record
      -- it. The rows' business-day count and holidays are the domain's walk (review F3; see the open item on deadline_clock_guard).
      if v_sd is null or v_ftc is null or v_sd > now() or v_ftc > now() then
        raise exception 'windows_open: an override waits until both cancellation windows have ended' using errcode = 'RT409';
      end if;
    else
      raise exception 'a hold release names its kind' using errcode = 'check_violation';
    end if;
    new.hold_released_at := now();
    new.work_commenced_at := now();
    new.hold_released_by := app_user_id();

  elsif v_move = 'cancel' then
    perform lock_quote_chain(old.project_id, old.option_id);
    if new.cancellation_sent_at is null or new.cancellation_received_at is null or new.cancellation_method is null then
      raise exception 'a cancellation states when it was sent and received, and how' using errcode = 'check_violation';
    end if;
    if new.cancellation_sent_at > now() or new.cancellation_received_at > now() then
      raise exception 'a cancellation''s stated times cannot be in the future' using errcode = 'check_violation';
    end if;
    if new.cancellation_received_at < new.cancellation_sent_at then
      raise exception 'a cancellation is received after it is sent' using errcode = 'check_violation';
    end if;
    if new.cancellation_file_id is not null and not exists (
         select 1 from agreement_return_file f where f.company_id = old.company_id and f.id = new.cancellation_file_id
            and f.agreement_id = old.id and f.purpose = 'cancellation') then
      raise exception 'a cancellation''s file is one returned for this agreement''s cancellation' using errcode = 'check_violation';
    end if;
    new.cancelled_by := app_user_id();
    new.cancelled_at := now();
    new.cancelled_xact := current_xact();

  else
    perform lock_quote_chain(old.project_id, old.option_id);
    new.voided_by := app_user_id();
    new.voided_at := now();
  end if;
  return new;
end
$$;
create trigger agreement_guard before insert or update or delete on agreement for each row execute function agreement_guard();
create trigger agreement_revision before update on agreement for each row execute function bump_revision();
create trigger agreement_no_truncate before truncate on agreement for each statement execute function append_only();
create trigger agreement_audit after insert or update on agreement for each row execute function audit_row();

-- ---------- agreement_signer: who signs, written only with the agreement ----------
create table agreement_signer (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  agreement_id uuid not null,
  project_contact_id uuid not null,
  display_name text not null check (length(trim(display_name)) > 0),  -- the contact's name when the agreement was prepared
  relationship signer_relationship not null,
  position smallint not null check (position between 1 and 10),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, agreement_id, project_contact_id),
  unique (company_id, agreement_id, position),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  foreign key (company_id, project_contact_id) references project_contact (company_id, id)
);

create function agreement_signer_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  v_name text;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin names an agreement''s signers' using errcode = 'insufficient_privilege';
  end if;
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a signer belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if a.created_xact <> current_xact() or a.state <> 'approved' then
    raise exception 'signers are written only with their agreement, in the transaction that prepares it' using errcode = 'insufficient_privilege';
  end if;
  select ct.name into v_name
    from project_contact pc join contact ct on ct.company_id = pc.company_id and ct.id = pc.contact_id
   where pc.company_id = new.company_id and pc.id = new.project_contact_id and pc.project_id = a.project_id and pc.role in ('owner', 'signer');
  if not found then
    raise exception 'a signer is an owner or signer contact on the agreement''s project' using errcode = 'check_violation';
  end if;
  new.display_name := v_name;
  new.created_at := now();
  return new;
end
$$;
create trigger agreement_signer_guard before insert on agreement_signer for each row execute function agreement_signer_guard();
create trigger agreement_signer_append_only before update or delete on agreement_signer for each row execute function append_only();
create trigger agreement_signer_no_truncate before truncate on agreement_signer for each statement execute function append_only();
create trigger agreement_signer_audit after insert on agreement_signer for each row execute function audit_row();

-- ---------- agreement_document: the contract, the notice and the execution record, stored byte for byte ----------
create table agreement_document (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  agreement_id uuid not null,
  kind text not null check (kind in ('contract', 'notice', 'execution_record')),
  schema text not null,
  media_type text not null default 'application/pdf' check (media_type = 'application/pdf'),
  renderer text not null default 'rooftec-textpdf/1' check (renderer = 'rooftec-textpdf/1'),
  document_json text not null,
  document_json_sha256 text not null,
  pdf bytea not null,
  byte_size integer not null,
  sha256 text not null,
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, agreement_id, kind),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  constraint kind_schema check ((kind = 'contract' and schema = 'rooftec.contract/1') or (kind = 'notice' and schema = 'rooftec.cancellation-notice/1')
                                or (kind = 'execution_record' and schema = 'rooftec.execution-record/1')),
  constraint document_json_hash check (document_json_sha256 = encode(sha256(convert_to(document_json, 'UTF8')), 'hex')),
  constraint pdf_shape check (octet_length(pdf) between 5 and 2000000 and substring(pdf from 1 for 5) = '\x255044462d'::bytea),
  constraint pdf_size check (byte_size = octet_length(pdf)),
  constraint pdf_hash check (sha256 = encode(sha256(pdf), 'hex'))
);

create function agreement_document_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin renders an agreement''s documents' using errcode = 'insufficient_privilege';
  end if;
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a document belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if new.kind in ('contract', 'notice') then
    if a.created_xact <> current_xact() or a.state <> 'approved' then
      raise exception 'the contract and notice are rendered once, in the transaction that prepares the agreement' using errcode = 'insufficient_privilege';
    end if;
    if new.sha256 is distinct from (case new.kind when 'contract' then a.contract_sha256 else a.notice_sha256 end) then
      raise exception 'the stored % is the one the agreement binds', new.kind using errcode = 'insufficient_privilege';
    end if;
  elsif a.state <> 'approved' then
    raise exception 'the execution record is rendered once, in the transaction that executes the agreement' using errcode = 'insufficient_privilege';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
-- At commit: an execution record exists only in the transaction that executed its agreement.
create function agreement_document_commit_check() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not exists (select 1 from agreement a where a.company_id = new.company_id and a.id = new.agreement_id
                  and a.state in ('executed', 'cancelled') and a.executed_xact = new.created_xact) then
    raise exception 'an execution record is stored only in the transaction that executes its agreement' using errcode = 'insufficient_privilege';
  end if;
  return null;
end
$$;
create trigger agreement_document_guard before insert on agreement_document for each row execute function agreement_document_guard();
create trigger agreement_document_append_only before update or delete on agreement_document for each row execute function append_only();
create trigger agreement_document_no_truncate before truncate on agreement_document for each statement execute function append_only();
create trigger agreement_document_audit after insert on agreement_document for each row execute function audit_row_except('pdf', 'document_json');
create constraint trigger agreement_document_commit_check after insert on agreement_document deferrable initially deferred
  for each row when (new.kind = 'execution_record') execute function agreement_document_commit_check();

-- ---------- agreement_return_file: signed paper, photographed or scanned, and the customer's cancellation ----------
create table agreement_return_file (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  agreement_id uuid not null,
  purpose text not null check (purpose in ('signature', 'acknowledgment', 'cancellation')),
  media_type text not null check (media_type in ('application/pdf', 'image/jpeg', 'image/png')),
  bytes bytea not null,
  byte_size integer not null check (byte_size between 5 and 50000000),  -- PHO-3, the largest single photo
  sha256 text not null,
  uploaded_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, agreement_id, sha256, purpose),     -- the same bytes may be returned for another purpose (review F40)
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  constraint file_magic check (
    (media_type = 'application/pdf' and substring(bytes from 1 for 5) = '\x255044462d'::bytea)
    or (media_type = 'image/jpeg' and substring(bytes from 1 for 3) = '\xffd8ff'::bytea)
    or (media_type = 'image/png' and substring(bytes from 1 for 8) = '\x89504e470d0a1a0a'::bytea)),
  constraint file_size check (byte_size = octet_length(bytes)),
  constraint file_hash check (sha256 = encode(sha256(bytes), 'hex'))
);
alter table agreement add constraint agreement_cancellation_file
  foreign key (company_id, cancellation_file_id) references agreement_return_file (company_id, id);

create function agreement_return_file_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v_state agreement_state;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin records a returned file' using errcode = 'insufficient_privilege';
  end if;
  select a.state into v_state from agreement a where a.company_id = new.company_id and a.id = new.agreement_id;
  if not found then
    raise exception 'a returned file belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if not (v_state = 'approved' or (v_state = 'executed' and new.purpose in ('acknowledgment', 'cancellation'))) then
    raise exception 'agreement_closed: this agreement is %; it takes no more % files', v_state, new.purpose using errcode = 'RT409';
  end if;
  new.uploaded_by := app_user_id();
  new.created_at := now();
  return new;
end
$$;
create trigger agreement_return_file_guard before insert on agreement_return_file for each row execute function agreement_return_file_guard();
create trigger agreement_return_file_append_only before update or delete on agreement_return_file for each row execute function append_only();
create trigger agreement_return_file_no_truncate before truncate on agreement_return_file for each statement execute function append_only();
create trigger agreement_return_file_audit after insert on agreement_return_file for each row execute function audit_row_except('bytes');

-- ---------- agreement_signature: the SignatureEvidence entity (CG4) ----------
-- A manual row is Owner/Admin's record of a returned signed paper. A signing-page row is the simulated page's record:
-- always simulated, written only in the link's own signed context, never counting (until counsel approves the page
-- and a migration relaxes signature_mode).
create table agreement_signature (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  agreement_id uuid not null,
  version_id uuid not null,
  project_contact_id uuid not null,
  contract_sha256 text not null check (contract_sha256 ~ '^[0-9a-f]{64}$'),
  notice_sha256 text not null check (notice_sha256 ~ '^[0-9a-f]{64}$'),
  method signature_method not null,
  capability_mode capability_mode not null,
  returned_file_id uuid,
  signed_at_stated timestamptz not null,
  notice_acknowledged_at timestamptz,
  ack_returned_file_id uuid,
  typed_name text check (typed_name is null or length(trim(typed_name)) between 1 and 120),
  link_id uuid,
  recorded_by text references auth_user ("id"),
  recorded_at timestamptz not null default now(),
  idempotency_key text not null check (length(idempotency_key) between 8 and 300),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  foreign key (company_id, version_id) references estimate_version (company_id, id),
  foreign key (company_id, project_contact_id) references project_contact (company_id, id),
  foreign key (company_id, returned_file_id) references agreement_return_file (company_id, id),
  foreign key (company_id, ack_returned_file_id) references agreement_return_file (company_id, id),
  constraint signature_mode check (
    (method = 'signing_page' and capability_mode = 'simulated' and link_id is not null and typed_name is not null
     and recorded_by is null and returned_file_id is null)
    or (method in ('pdf_returned', 'paper_in_person') and capability_mode = 'manual' and returned_file_id is not null
        and recorded_by is not null and link_id is null and typed_name is null)),
  constraint ack_pair check (ack_returned_file_id is null or notice_acknowledged_at is not null)
);
-- One counting signature per signer.
create unique index agreement_signature_one_counting on agreement_signature (company_id, agreement_id, project_contact_id)
  where capability_mode in ('manual', 'live');
create index agreement_signature_agreement_idx on agreement_signature (company_id, agreement_id);

create function agreement_signature_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  ver estimate_version%rowtype;
  ctx record;
  l record;
  v_state agreement_state;
begin
  if tg_op = 'DELETE' then
    raise exception 'a signature is never deleted (invariant 5)' using errcode = 'insufficient_privilege';
  end if;

  if tg_op = 'UPDATE' then
    -- Append-only, except one set-once acknowledgment of the notice by Owner/Admin.
    if (to_jsonb(new) - array['notice_acknowledged_at', 'ack_returned_file_id']) is distinct from (to_jsonb(old) - array['notice_acknowledged_at', 'ack_returned_file_id']) then
      raise exception 'a signature is append-only; only its notice acknowledgment is recorded later, once' using errcode = 'insufficient_privilege';
    end if;
    if old.notice_acknowledged_at is not null then
      raise exception 'already_recorded: the acknowledgment is recorded once' using errcode = 'RT409';
    end if;
    if not is_active_member(old.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin records an acknowledgment' using errcode = 'insufficient_privilege';
    end if;
    if old.capability_mode not in ('manual', 'live') then
      raise exception 'a simulated signature has no acknowledgment that counts (invariant 10)' using errcode = 'insufficient_privilege';
    end if;
    if new.notice_acknowledged_at is null or new.notice_acknowledged_at > now() then
      raise exception 'an acknowledgment states when it was given, no later than now' using errcode = 'check_violation';
    end if;
    if new.ack_returned_file_id is not null and not exists (
         select 1 from agreement_return_file f where f.company_id = old.company_id and f.id = new.ack_returned_file_id and f.agreement_id = old.agreement_id) then
      raise exception 'an acknowledgment''s file is one returned for this agreement' using errcode = 'check_violation';
    end if;
    select x.state into v_state from agreement x where x.company_id = old.company_id and x.id = old.agreement_id;
    if v_state not in ('approved', 'executed') then
      raise exception 'agreement_closed: this agreement is %', v_state using errcode = 'RT409';
    end if;
    return new;
  end if;

  -- INSERT
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a signature belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if new.version_id is distinct from a.version_id then
    raise exception 'a signature names its agreement''s quote version' using errcode = 'check_violation';
  end if;
  -- The quote-chain locks: a void, a new version or an execution either committed before these checks or waits.
  perform lock_quote_chain(a.project_id, a.option_id);
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  select * into ver from estimate_version v where v.company_id = new.company_id and v.id = new.version_id;
  if a.state <> 'approved' or ver.state not in ('approved', 'issued', 'accepted')
     or exists (select 1 from estimate_version s where s.company_id = ver.company_id and s.supersedes_id = ver.id) then
    raise exception 'late_signature: the agreement is no longer open for signatures (voided, executed, cancelled, or its version closed or superseded)'
      using errcode = 'RT409';
  end if;
  if new.contract_sha256 is distinct from a.contract_sha256 or new.notice_sha256 is distinct from a.notice_sha256 then
    raise exception 'document_mismatch: a signature binds the agreement''s contract and notice' using errcode = 'RT409';
  end if;
  if not exists (select 1 from agreement_signer s where s.company_id = new.company_id and s.agreement_id = new.agreement_id
                  and s.project_contact_id = new.project_contact_id) then
    raise exception 'not_a_signer: that contact does not sign this agreement' using errcode = 'RT409';
  end if;
  select r.user_id, r.link_id into ctx from app_request_context() r;

  if new.method = 'signing_page' then
    -- The simulated page, in its link's own signed context: the signer is the link's audience, never the request's.
    if ctx.user_id is not null or ctx.link_id is null or new.link_id is distinct from ctx.link_id then
      raise exception 'a signing-page signature is written only through its own link' using errcode = 'insufficient_privilege';
    end if;
    select s.* into l from signed_link s where s.company_id = new.company_id and s.id = ctx.link_id;
    if not found or l.revoked_at is not null or l.expires_at <= now() or l.purpose <> 'review_and_sign'
       or l.project_contact_id is distinct from new.project_contact_id or l.agreement_id is distinct from new.agreement_id
       or l.version_id is distinct from new.version_id
       or not (l.files @> jsonb_build_array(jsonb_build_object('kind', 'contract', 'sha256', new.contract_sha256))) then
      raise exception 'this link does not sign this document for this signer' using errcode = 'insufficient_privilege';
    end if;
    if left(new.idempotency_key, 42) is distinct from ('link:' || ctx.link_id::text || ':') then
      raise exception 'a link''s signature key names its link' using errcode = 'insufficient_privilege';
    end if;
    -- F-A: another version of the project accepted closes this version's links (the route answers 410 link_closed).
    if project_has_accepted_version(new.company_id, a.project_id, new.version_id) then
      raise exception 'version_accepted: another version of this project is accepted; changes go through a change order (T15)' using errcode = 'RT409';
    end if;
    if new.returned_file_id is not null or new.notice_acknowledged_at is not null or new.ack_returned_file_id is not null then
      raise exception 'a signing-page signature carries no file and no acknowledgment' using errcode = 'insufficient_privilege';
    end if;
    new.signed_at_stated := now();
    new.recorded_by := null;
  else
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin records a signed return' using errcode = 'insufficient_privilege';
    end if;
    if not exists (select 1 from agreement_return_file f where f.company_id = new.company_id and f.id = new.returned_file_id
                    and f.agreement_id = new.agreement_id) then
      raise exception 'a signed return names a file returned for this agreement' using errcode = 'insufficient_privilege';
    end if;
    if new.signed_at_stated < a.approved_at or new.signed_at_stated > now() then
      raise exception 'the stated signing time falls between the agreement''s approval and now' using errcode = 'check_violation';
    end if;
    if new.notice_acknowledged_at is not null and new.notice_acknowledged_at > now() then
      raise exception 'an acknowledgment states when it was given, no later than now' using errcode = 'check_violation';
    end if;
    if new.ack_returned_file_id is not null and not exists (
         select 1 from agreement_return_file f where f.company_id = new.company_id and f.id = new.ack_returned_file_id and f.agreement_id = new.agreement_id) then
      raise exception 'an acknowledgment''s file is one returned for this agreement' using errcode = 'check_violation';
    end if;
    -- A counting signature needs the agreement delivered to that signer first, by a manual or live delivery Carson
    -- confirmed as sent: a simulated message never satisfies this gate (invariant 10).
    if not exists (select 1 from delivery d
                    where d.company_id = new.company_id and d.agreement_id = new.agreement_id and d.project_contact_id = new.project_contact_id
                      and d.purpose in ('agreement', 'reminder') and d.status = 'sent' and d.capability_mode in ('manual', 'live')
                      and d.sent_at <= new.signed_at_stated) then
      raise exception 'not_delivered: the agreement was not delivered to this signer (confirmed as sent) before the stated signing time'
        using errcode = 'RT409';
    end if;
    new.recorded_by := app_user_id();
  end if;
  new.recorded_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
create trigger agreement_signature_guard before insert or update or delete on agreement_signature
  for each row execute function agreement_signature_guard();
create trigger agreement_signature_no_truncate before truncate on agreement_signature for each statement execute function append_only();
create trigger agreement_signature_audit after insert or update on agreement_signature for each row execute function audit_row();

-- ---------- deadline_clock: the SD, FTC, hold and refund clocks (S31, N18-5) ----------
-- The rule column holds the pack slice used: elapsed hours, or the business days with every walked day and its kind.
create table deadline_clock (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  agreement_id uuid not null,
  kind deadline_kind not null,
  trigger text not null check (trigger in ('executed_at', 'cancellation_received')),
  starts_at timestamptz not null,
  start_local_day date not null,
  due_at timestamptz,
  due_local_day date,
  unknown_reason text check (unknown_reason is null or length(trim(unknown_reason)) between 1 and 500),
  rule jsonb not null check (jsonb_typeof(rule) = 'object'),
  rules_pack_version text not null,
  rules_pack_sha256 text not null check (rules_pack_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, agreement_id, kind),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  constraint kind_trigger check ((kind = 'refund') = (trigger = 'cancellation_received')),
  constraint due_or_reason check (
    (kind in ('sd_signing', 'ftc', 'hold') and (due_at is null) = (unknown_reason is not null))
    or (kind = 'refund' and due_at is null and (due_local_day is null) = (unknown_reason is not null)))
);

-- A walked window as recorded: consecutive days from the day after the start, Sundays (and only Sundays) skipped as
-- Sundays, business days counted 1, 2, 3 ..., ending on the last business day. It classifies no holiday: the walk
-- itself is the domain's, from the rules pack.
create function deadline_walk_check(p_rule jsonb, p_start date, p_last date) returns void
  language plpgsql immutable set search_path = public, pg_temp
  as $$
declare
  v_days jsonb := p_rule -> 'days';
  v_target int;
  v_expect date := p_start;
  v_n int := 0;
  e jsonb;
begin
  if (p_rule ->> 'businessDays') !~ '^[1-9][0-9]{0,2}$' or jsonb_typeof(v_days) is distinct from 'array' or jsonb_array_length(v_days) = 0 then
    raise exception 'a walked clock records its business days and every walked day' using errcode = 'check_violation';
  end if;
  v_target := (p_rule ->> 'businessDays')::int;
  for e in select value from jsonb_array_elements(v_days) loop
    v_expect := v_expect + 1;
    if (e ->> 'day') is distinct from to_char(v_expect, 'YYYY-MM-DD') then
      raise exception 'the walked days run day by day from the day after the start' using errcode = 'check_violation';
    end if;
    if (e ->> 'kind') = 'business' then
      v_n := v_n + 1;
      if (e ->> 'n') is distinct from v_n::text then
        raise exception 'business days are counted 1, 2, 3 in order' using errcode = 'check_violation';
      end if;
    elsif (e ->> 'kind') in ('sunday', 'holiday', 'observed_holiday') then
      if (e -> 'n') is distinct from 'null'::jsonb then
        raise exception 'a skipped day carries no count' using errcode = 'check_violation';
      end if;
    else
      raise exception 'a walked day is a business day, a Sunday or a holiday' using errcode = 'check_violation';
    end if;
    if (extract(dow from v_expect) = 0) <> ((e ->> 'kind') = 'sunday') then
      raise exception 'Sundays, and only Sundays, are skipped as Sundays (CLK-4)' using errcode = 'check_violation';
    end if;
  end loop;
  if v_n <> v_target or v_expect <> p_last or (v_days -> -1 ->> 'kind') <> 'business' then
    raise exception 'the walk ends on its last business day, which is the clock''s due day' using errcode = 'check_violation';
  end if;
end
$$;

-- A consistency backstop for every clock row; the walk itself stays in the domain.
create function deadline_clock_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  v_sd timestamptz;
  v_ftc timestamptz;
  v_windows int;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin writes a clock' using errcode = 'insufficient_privilege';
  end if;
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a clock belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if new.rules_pack_version is distinct from a.rules_pack_version or new.rules_pack_sha256 is distinct from a.rules_pack_sha256 then
    raise exception 'a clock uses the rules pack its agreement froze' using errcode = 'insufficient_privilege';
  end if;
  if new.kind = 'refund' then
    if a.state <> 'cancelled' or a.cancelled_xact is distinct from current_xact() then
      raise exception 'the refund clock is written in the transaction that records the cancellation' using errcode = 'insufficient_privilege';
    end if;
    if new.starts_at is distinct from a.cancellation_received_at then
      raise exception 'the refund clock starts when the cancellation was received' using errcode = 'check_violation';
    end if;
    if new.due_local_day is distinct from a.refund_due_by then
      raise exception 'the refund clock''s due day is the agreement''s refund_due_by' using errcode = 'check_violation';
    end if;
  else
    if a.state <> 'executed' or a.executed_xact is distinct from current_xact() then
      raise exception 'the SD, FTC and hold clocks are written in the executing transaction' using errcode = 'insufficient_privilege';
    end if;
    if new.starts_at is distinct from a.executed_at then
      raise exception 'a cancellation window starts at executed_at' using errcode = 'check_violation';
    end if;
  end if;
  -- The local day of the start in CLK-1, never the UTC day.
  if new.start_local_day is distinct from (new.starts_at at time zone a.time_zone)::date then
    raise exception 'a clock''s start day is the local day of its start (CLK-1)' using errcode = 'check_violation';
  end if;

  -- Open item (T13 review, F3): the SD hours, the mail grace, the FTC and refund business-day counts and the holiday
  -- classification are all checked against the row's own rule and recorded walk, not against the pack the agreement
  -- froze (only its version and hash are stored). No route lets anyone choose these rows, and execute and cancellation
  -- refuse a pack whose hash differs from the frozen one; but a complete execution done by hand in raw request SQL as
  -- Owner/Admin could write a self-consistent, miscounted walk. Closing it needs the pack's data frozen on the agreement
  -- and a second walk here.
  if new.kind = 'sd_signing' then
    if (new.rule ->> 'elapsedHours') !~ '^[1-9][0-9]{0,3}$'
       or new.due_at is distinct from new.starts_at + make_interval(hours => (new.rule ->> 'elapsedHours')::int) then
      raise exception 'the SD window ends exactly the pack''s elapsed hours after its trigger (CLK-3)' using errcode = 'check_violation';
    end if;
    if new.due_local_day is not null and new.due_local_day <> (new.due_at at time zone a.time_zone)::date then
      raise exception 'the SD window''s due day is the local day it ends' using errcode = 'check_violation';
    end if;
  elsif new.kind in ('ftc', 'refund') then
    if new.due_local_day is not null then
      perform deadline_walk_check(new.rule, new.start_local_day, new.due_local_day);
    end if;
    if new.kind = 'ftc' then
      if (new.due_local_day is null) <> (new.due_at is null) then
        raise exception 'a known FTC window has its last business day and its end' using errcode = 'check_violation';
      end if;
      -- The span backstop (plan section 4, corrected from 4 to 3: a Monday start with no holiday ends on Thursday).
      -- Three business days, Saturdays counted, end 3 to 10 local days after the start day; a shorter or longer walk is
      -- refused even when it agrees with itself.
      if new.due_local_day is not null and (new.due_local_day - new.start_local_day) not between 3 and 10 then
        raise exception 'the FTC window ends 3 to 10 local days after its start day (CLK-4)' using errcode = 'check_violation';
      end if;
      if new.due_at is distinct from local_midnight_after(new.due_local_day, a.time_zone) then
        raise exception 'the FTC window ends at the local midnight ending its last business day (CLK-4)' using errcode = 'check_violation';
      end if;
    end if;
  else
    -- The hold: after both windows, in this transaction; never released before a window ends.
    select count(*)::int into v_windows from deadline_clock k
     where k.company_id = new.company_id and k.agreement_id = new.agreement_id and k.kind in ('sd_signing', 'ftc') and k.created_xact = current_xact();
    if v_windows <> 2 then
      raise exception 'the hold is written after both cancellation windows' using errcode = 'insufficient_privilege';
    end if;
    select k.due_at into v_sd from deadline_clock k where k.company_id = new.company_id and k.agreement_id = new.agreement_id and k.kind = 'sd_signing';
    select k.due_at into v_ftc from deadline_clock k where k.company_id = new.company_id and k.agreement_id = new.agreement_id and k.kind = 'ftc';
    if v_sd is null or v_ftc is null then
      if new.due_at is not null or new.unknown_reason is distinct from 'a cancellation window is unknown (CLK-5 holiday table)' then
        raise exception 'the hold is unknown while a cancellation window is' using errcode = 'check_violation';
      end if;
    elsif (new.rule ->> 'mailGraceHours') is null then
      if new.due_at is not null or new.unknown_reason is distinct from 'mail grace is not set (CLK-6)' then
        raise exception 'the hold is unknown while mail grace is not set (CLK-6)' using errcode = 'check_violation';
      end if;
    elsif (new.rule ->> 'mailGraceHours') !~ '^[1-9][0-9]{0,3}$'
          or new.due_at is distinct from greatest(v_sd, v_ftc) + make_interval(hours => (new.rule ->> 'mailGraceHours')::int) then
      raise exception 'the hold releases the mail grace after the later window (CLK-7), never before a window ends' using errcode = 'check_violation';
    end if;
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
create trigger deadline_clock_guard before insert on deadline_clock for each row execute function deadline_clock_guard();
create trigger deadline_clock_append_only before update or delete on deadline_clock for each row execute function append_only();
create trigger deadline_clock_no_truncate before truncate on deadline_clock for each statement execute function append_only();
create trigger deadline_clock_audit after insert on deadline_clock for each row execute function audit_row();

-- ---------- at commit: an execution and a cancellation are whole ----------
-- Execution: the SD, FTC and hold clocks, and a queued manual executed copy for every signer (invariant 9; a simulated
-- copy satisfies no gate, invariant 10), all in the executing transaction. Cancellation: its refund clock, with the agreement's refund_due_by.
create function agreement_commit_check() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if new.state = 'executed' then
    if (select count(*) from deadline_clock k where k.company_id = new.company_id and k.agreement_id = new.id
         and k.kind in ('sd_signing', 'ftc', 'hold') and k.created_xact = new.executed_xact) <> 3 then
      raise exception 'execution writes the SD, FTC and hold clocks in the executing transaction' using errcode = 'insufficient_privilege';
    end if;
    if exists (select 1 from agreement_signer s where s.company_id = new.company_id and s.agreement_id = new.id
                and not exists (select 1 from delivery d where d.company_id = s.company_id and d.agreement_id = s.agreement_id
                                 and d.project_contact_id = s.project_contact_id and d.purpose = 'executed_copy'
                                 and d.capability_mode in ('manual', 'live') and d.status <> 'suppressed'
                                 and d.created_xact = new.executed_xact)) then
      raise exception 'execution queues the executed copy for every signer in the executing transaction (invariant 9)' using errcode = 'insufficient_privilege';
    end if;
  elsif new.state = 'cancelled' then
    if not exists (select 1 from deadline_clock k where k.company_id = new.company_id and k.agreement_id = new.id and k.kind = 'refund'
                    and k.created_xact = new.cancelled_xact and k.due_local_day is not distinct from new.refund_due_by) then
      raise exception 'a cancellation writes its refund clock in the same transaction (CLK-8)' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return null;
end
$$;
create constraint trigger agreement_commit_check after update on agreement deferrable initially deferred
  for each row when (old.state is distinct from new.state and new.state in ('executed', 'cancelled'))
  execute function agreement_commit_check();

-- ---------- evidence: the reserved kinds, and the link's consent ----------
-- quote_acceptance and e_records_consent are recorded only by an active Owner/Admin, about a named subject, and name
-- the acting user as their capturer. A link session may add only its own audience's simulated e-records consent,
-- stamped now and naming the link. Other kinds (photos) are left as written: a photo's evidence names its capturer,
-- who may differ from its uploader. The owner's own sessions are not checked.
create function evidence_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  ctx record;
  l record;
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  select r.user_id, r.link_id into ctx from app_request_context() r;
  if ctx.user_id is not null then
    if new.kind in ('quote_acceptance', 'e_records_consent') then
      if not is_active_member(new.company_id, array['owner_admin']::member_role[]) or new.subject_table is null or new.subject_id is null then
        raise exception '% evidence is recorded by an active Owner/Admin about a named record', new.kind using errcode = 'insufficient_privilege';
      end if;
      new.captured_by := ctx.user_id;
    end if;
    return new;
  end if;
  if ctx.link_id is not null then
    select s.* into l from signed_link s where s.company_id = new.company_id and s.id = ctx.link_id;
    if not found or l.revoked_at is not null or l.expires_at <= now() or l.purpose <> 'review_and_sign'
       or new.kind <> 'e_records_consent' or new.capability_mode <> 'simulated'
       or new.subject_table is distinct from 'project_contact' or new.subject_id is distinct from l.project_contact_id::text
       or new.captured_by is not null then
      raise exception 'a customer link records only its own audience''s simulated e-records consent' using errcode = 'insufficient_privilege';
    end if;
    new.captured_at := now();
    new.created_at := now();
    new.detail := coalesce(new.detail, '{}'::jsonb) || jsonb_build_object('link_id', ctx.link_id::text);
    return new;
  end if;
  raise exception 'evidence is recorded in a user''s or a link''s context' using errcode = 'insufficient_privilege';
end
$$;
create trigger evidence_guard before insert on evidence for each row execute function evidence_guard();

-- ---------- the order gate T15's purchase and dispatch triggers call ----------
create function order_hold_allows(p_company uuid, p_project uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$
    select exists (select 1 from agreement a where a.company_id = p_company and a.project_id = p_project
                    and a.state = 'executed' and a.hold_released_at is not null)
  $$;

-- ---------- row-level security: one tenant policy each, the company read once per statement ----------
do $$
declare t text;
begin
  foreach t in array array['agreement', 'agreement_signer', 'agreement_document', 'agreement_return_file', 'agreement_signature', 'deadline_clock'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
  end loop;
end
$$;

-- ---------- what the runtime role may do: no delete or truncate; updates only on the columns a move names ----------
grant select, insert on agreement, agreement_signer, agreement_document, agreement_return_file, agreement_signature, deadline_clock to rooftec_app;
grant update (state, oral_notice_at, oral_notice_by, execution_key, acceptance_evidence_id, hold_release_kind, hold_override_reason,
              cancellation_sent_at, cancellation_received_at, cancellation_method, cancellation_note, cancellation_file_id, refund_due_by, void_reason)
  on agreement to rooftec_app;
grant update (notice_acknowledged_at, ack_returned_file_id) on agreement_signature to rooftec_app;
grant execute on function local_midnight_after(date, text), order_hold_allows(uuid, uuid), deadline_walk_check(jsonb, date, date) to rooftec_app;
