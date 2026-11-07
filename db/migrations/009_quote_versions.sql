-- 009: versioned, immutable quotes (T12, Stage C, P04).
--
-- Rules this file sets up (docs/spec/c-asphalt.md T12, invariants.md 2, 3, 4, 7 and 10; T12 plan section 3):
--   * an option (CG3) holds a chain of versions; v(n+1) names v(n) in supersedes_id, the chain never forks, and
--     a superseded version is never approved or accepted;
--   * a version freezes its inputs once, at insert: the canonical snapshot (with its SHA-256, checked here), the
--     customer view, the stored views and warnings, and every frozen pricing column. CONTENT never changes in
--     any state; only the LIFECYCLE columns move, and only along the transition table below;
--   * Owner/Admin approves every version (Dec. 15). Approval stores the customer PDF rendered in the approving
--     transaction and binds document_sha256 = SHA-256 of its bytes, checked here;
--   * acceptance is Owner/Admin's record of manual or live evidence about this version and this document hash
--     (invariant 10); an accepted version never changes again, not even a no-op update (invariant 2), and a
--     project has at most one accepted version (CG3; T15 replaces the index for change orders);
--   * the actor and time columns are set by the triggers, never by the request; the runtime role may update
--     only the lifecycle columns a move names (column grants below);
--   * nothing here is deleted or truncated; transitions audit as 'update', without the large frozen texts;
--   * a prepare, approval or acceptance takes the project's quote lock, then the option's (lock_quote_chain), and
--     runs under READ COMMITTED, so its checks of the rest of the chain see every move committed before it.
--
-- estimate_version columns:
--   CONTENT (frozen from insert): id, company_id, project_id, property_id, option_id, number, supersedes_id,
--     idempotency_key, request_sha256, pricing_mode, price_basis, base_cents, extras_cents, total_cents,
--     total_unknown_reason, overhead_pct, overhead_override_reason, overhead_max_pct, margin_pct, floor_check,
--     constants_version, recipe_id, recipe_version, priced_at, hold_days, snapshot_json, snapshot_sha256,
--     customer_json, view_estimate, view_internal, warnings, prepared_by, created_at, created_xact.
--   LIFECYCLE (the only columns that change): state, state_reason, approved_by, approved_at,
--     approved_snapshot_sha256, document_sha256, valid_until, accepted_by, accepted_at, accepted_evidence_id,
--     acceptance_key, closed_by, closed_at, revision, updated_at.
-- tests/integration/t12-schema.test.ts classifies every column, so a new column fails until it is placed.

create type quote_version_state as enum ('draft', 'returned', 'approved', 'accepted', 'voided');
create type pricing_mode as enum ('direct-rate', 'cost-derived', 'final-entered');
create type price_basis as enum ('cash', 'insurance');

-- ---------- helpers ----------
-- Whether app.user_id is an active member of the company with one of the roles. The company is filtered
-- explicitly: the migration owner bypasses row-level security, and the result must not depend on it.
create function is_active_member(p_company uuid, p_roles member_role[]) returns boolean
  language sql stable
  as $$
    select app_user_id() is not null and exists (
      select 1 from membership m
       where m.company_id = p_company and m.user_id = app_user_id() and m.revoked_at is null and m.role = any (p_roles))
  $$;

-- The current transaction's id, so a row can prove it was written in the same transaction as another.
create function current_xact() returns bigint
  language sql stable
  as $$ select pg_current_xact_id()::text::bigint $$;

-- The moves a version makes: packages/domain/src/quote.ts VERSION_TRANSITIONS holds the same table, and the
-- schema test compares the two.
create function estimate_version_transitions() returns table (from_state quote_version_state, to_state quote_version_state)
  language sql immutable
  as $$
    values ('draft'::quote_version_state, 'approved'::quote_version_state),
           ('draft', 'returned'),
           ('draft', 'voided'),
           ('approved', 'accepted'),
           ('approved', 'voided')
  $$;

-- audit_row() without the named keys in before and after (the large frozen texts and the PDF bytes; their
-- SHA-256 columns stay in the audit row). audit_row() itself is unchanged.
create function audit_row_except() returns trigger
  language plpgsql
  as $$
declare
  row_json jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  insert into audit_event (company_id, actor_user_id, action, table_name, record_id, before, after)
  values (
    (row_json ->> 'company_id')::uuid,
    app_user_id(),
    lower(tg_op),
    tg_table_name,
    row_json ->> 'id',
    case when tg_op <> 'INSERT' then to_jsonb(old) - tg_argv end,
    case when tg_op <> 'DELETE' then to_jsonb(new) - tg_argv end
  );
  return null;
end
$$;

-- The locks a chain check runs under, in this order: the project's quote lock, then the option's (the server takes
-- the same keys first, in the same order; both are re-entrant). Every prepare, approval and acceptance in a project
-- takes both, so a check for an accepted version anywhere in the project, or for a successor in the option, sees
-- every move committed before it (review F2, F3). The checks read with each statement's fresh snapshot, which only
-- READ COMMITTED gives once a lock is held, so a write under REPEATABLE READ or SERIALIZABLE is refused.
create function lock_quote_chain(p_project uuid, p_option uuid) returns void
  language plpgsql
  as $$
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'quote versions change only under READ COMMITTED isolation, where each check sees the latest committed moves'
      using errcode = 'insufficient_privilege';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('estimate_project:' || p_project::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(p_option::text, 0));
end
$$;

grant execute on function is_active_member(uuid, member_role[]), current_xact(), estimate_version_transitions(),
  lock_quote_chain(uuid, uuid) to rooftec_app;

-- ---------- estimate_option (CG3): append-only ----------
create table estimate_option (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  position smallint not null check (position between 1 and 20),
  name text not null check (length(trim(name)) between 1 and 80),
  -- Null only on the option a first prepare creates for itself.
  idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 200),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, project_id, id),
  unique (company_id, project_id, position),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id)
);

create function estimate_option_guard() returns trigger
  language plpgsql
  as $$
begin
  if not is_active_member(new.company_id, array['owner_admin', 'estimator']::member_role[]) then
    raise exception 'only an active Owner/Admin or Estimator adds a quote option' using errcode = 'insufficient_privilege';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  return new;
end
$$;
create trigger estimate_option_guard before insert on estimate_option for each row execute function estimate_option_guard();
create trigger estimate_option_append_only before update or delete on estimate_option for each row execute function append_only();
create trigger estimate_option_no_truncate before truncate on estimate_option for each statement execute function append_only();
create trigger estimate_option_audit after insert on estimate_option for each row execute function audit_row();

-- ---------- estimate_version ----------
create table estimate_version (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  property_id uuid not null,
  option_id uuid not null,
  number integer not null check (number between 1 and 100),  -- an option holds at most 100 versions (review F21)
  supersedes_id uuid,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),

  -- frozen pricing: exactly one mode (PRC-4); money in integer cents; percentages as numeric(7,4) (MNY-2)
  pricing_mode pricing_mode not null,
  price_basis price_basis,
  base_cents bigint check (base_cents is null or base_cents > 0),
  extras_cents bigint not null default 0 check (extras_cents >= 0),
  total_cents bigint check (total_cents is null or total_cents > 0),
  total_unknown_reason text,
  overhead_pct numeric(7, 4) check (overhead_pct is null or overhead_pct >= 0),            -- the effective h
  overhead_override_reason text check (overhead_override_reason is null or length(trim(overhead_override_reason)) between 1 and 500),
  overhead_max_pct numeric(7, 4) check (overhead_max_pct is null or overhead_max_pct >= 0),  -- the frozen PRC-8
  margin_pct numeric(7, 4) check (margin_pct is null or (margin_pct >= 0 and margin_pct < 100)), -- PRC-9
  floor_check text check (floor_check is null or floor_check in ('floor not checked', 'at or above floor', 'below floor')),

  -- frozen provenance
  constants_version text not null check (length(trim(constants_version)) > 0),
  recipe_id text not null,
  recipe_version text not null,
  priced_at timestamptz not null,
  hold_days integer check (hold_days is null or hold_days between 1 and 365),            -- the frozen CLK-10
  snapshot_json text not null,
  snapshot_sha256 text not null,
  customer_json text not null,
  view_estimate jsonb not null,
  view_internal jsonb not null,
  warnings jsonb not null check (jsonb_typeof(warnings) = 'array'),
  prepared_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,

  -- lifecycle: the only columns that change
  state quote_version_state not null default 'draft',
  state_reason text,
  approved_by text references auth_user ("id"),
  approved_at timestamptz,
  approved_snapshot_sha256 text,
  document_sha256 text check (document_sha256 is null or document_sha256 ~ '^[0-9a-f]{64}$'),
  valid_until date,
  accepted_by text references auth_user ("id"),
  accepted_at timestamptz,
  accepted_evidence_id uuid,
  acceptance_key text check (acceptance_key is null or length(acceptance_key) between 8 and 200),
  closed_by text references auth_user ("id"),
  closed_at timestamptz,
  revision integer not null default 1,
  updated_at timestamptz not null default now(),

  unique (company_id, id),
  unique (company_id, option_id, number),
  unique (company_id, idempotency_key),
  unique (company_id, acceptance_key),
  unique (company_id, accepted_evidence_id),
  constraint quote_version_no_fork unique (company_id, supersedes_id),
  foreign key (company_id, project_id, option_id) references estimate_option (company_id, project_id, id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, property_id) references property (company_id, id),
  foreign key (company_id, supersedes_id) references estimate_version (company_id, id),
  foreign key (company_id, accepted_evidence_id) references evidence (company_id, id),

  constraint snapshot_hash check (snapshot_sha256 = encode(sha256(convert_to(snapshot_json, 'UTF8')), 'hex')),
  constraint basis_with_direct_rate check ((pricing_mode = 'direct-rate') = (price_basis is not null)),
  constraint extras_with_direct_rate check (extras_cents = 0 or pricing_mode = 'direct-rate'),
  constraint total_or_reason check ((total_cents is null) = (length(trim(coalesce(total_unknown_reason, ''))) > 0)),
  constraint total_is_base_plus_extras check (total_cents is null or (base_cents is not null and total_cents = base_cents + extras_cents)),
  constraint override_within_max check (overhead_override_reason is null or (overhead_max_pct is not null and overhead_pct <= overhead_max_pct)),
  constraint first_has_no_prior check ((number = 1) = (supersedes_id is null)),
  constraint approval_fields check (
    (approved_by is null and approved_at is null and document_sha256 is null and approved_snapshot_sha256 is null)
    or (approved_by is not null and approved_at is not null and document_sha256 is not null and approved_snapshot_sha256 is not null
        and approved_snapshot_sha256 = snapshot_sha256 and total_cents is not null)),
  constraint approval_by_state check (
    (state not in ('approved', 'accepted') or approved_at is not null) and (state not in ('draft', 'returned') or approved_at is null)),
  constraint accepted_fields check (
    (state = 'accepted') = (accepted_by is not null and accepted_at is not null and accepted_evidence_id is not null
                            and acceptance_key is not null and valid_until is not null)
    and (state = 'accepted' or (accepted_by is null and accepted_at is null and accepted_evidence_id is null and acceptance_key is null))),
  constraint closed_fields check (
    (state in ('returned', 'voided')) = (closed_by is not null and closed_at is not null and length(trim(coalesce(state_reason, ''))) between 1 and 500)
    and (state in ('returned', 'voided') or (closed_by is null and closed_at is null and state_reason is null))),
  constraint valid_until_needs_hold check (hold_days is not null or valid_until is null)
);
-- CG3: one accepted version per project. T15 replaces this for change orders.
create unique index estimate_version_one_accepted on estimate_version (company_id, project_id) where state = 'accepted';
create index estimate_version_project_idx on estimate_version (company_id, project_id);

-- The immutability guard (invariant 2). Its name sorts before estimate_version_revision, so it sees the row
-- before bump_revision moves revision and updated_at. Errors: 42501 for what is never allowed, RT409 for a
-- conflict with the current state of the chain (the API answers 409), 23503 for a reference outside the company.
create function estimate_version_guard() returns trigger
  language plpgsql
  as $$
declare
  lifecycle constant text[] := array['state', 'state_reason', 'approved_by', 'approved_at', 'approved_snapshot_sha256',
    'document_sha256', 'valid_until', 'accepted_by', 'accepted_at', 'accepted_evidence_id', 'acceptance_key',
    'closed_by', 'closed_at', 'revision', 'updated_at'];
  allowed text[];
  head_id uuid;
  head_number integer;
  local_day date;
  ev evidence%rowtype;
begin
  if tg_op = 'DELETE' then
    raise exception 'quote version % is never deleted; void it', old.id using errcode = 'insufficient_privilege';
  end if;

  if tg_op = 'INSERT' then
    -- One prepare, approval or acceptance at a time per project, then per option; the server takes the same locks
    -- first (re-entrant).
    perform lock_quote_chain(new.project_id, new.option_id);
    if new.state <> 'draft' or new.state_reason is not null or new.approved_by is not null or new.approved_at is not null
       or new.approved_snapshot_sha256 is not null or new.document_sha256 is not null or new.valid_until is not null
       or new.accepted_by is not null or new.accepted_at is not null or new.accepted_evidence_id is not null
       or new.acceptance_key is not null or new.closed_by is not null or new.closed_at is not null then
      raise exception 'a quote version starts as a draft with no approval, acceptance or closing' using errcode = 'insufficient_privilege';
    end if;
    if not is_active_member(new.company_id, array['owner_admin', 'estimator']::member_role[]) then
      raise exception 'only an active Owner/Admin or Estimator prepares a quote version' using errcode = 'insufficient_privilege';
    end if;
    if new.pricing_mode = 'final-entered' and not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'a typed final price is entered by Owner/Admin (PRC-11)' using errcode = 'insufficient_privilege';
    end if;
    -- LAB-6, LAB-7 and PRC-8 adjustments are typed internal costs: Owner/Admin, or an Estimator with the internal-cost
    -- grant (D8, Dec. 9), as the route's cost.read check (review F34).
    if (new.overhead_override_reason is not null
        or jsonb_array_length(coalesce(new.snapshot_json::jsonb #> '{choices,laborOverrides}', '[]')) > 0
        or jsonb_array_length(coalesce(new.snapshot_json::jsonb #> '{choices,steepAddOns}', '[]')) > 0)
       and not is_active_member(new.company_id, array['owner_admin']::member_role[])
       and not exists (select 1 from membership m
                        where m.company_id = new.company_id and m.user_id = app_user_id() and m.revoked_at is null
                          and m.role = 'estimator' and m.internal_cost_grant) then
      raise exception 'labor overrides, steep add-ons and overhead overrides need permission to see internal costs'
        using errcode = 'insufficient_privilege';
    end if;
    new.prepared_by := app_user_id();
    new.created_at := now();
    new.updated_at := now();
    new.revision := 1;
    new.created_xact := current_xact();

    select v.id, v.number into head_id, head_number
      from estimate_version v where v.company_id = new.company_id and v.option_id = new.option_id
     order by v.number desc limit 1;
    if head_id is null then
      if new.number <> 1 or new.supersedes_id is not null then
        raise exception 'head_moved: the option has no version yet, so this is version 1 with nothing before it' using errcode = 'RT409';
      end if;
    elsif new.number <> head_number + 1 or new.supersedes_id is distinct from head_id then
      raise exception 'head_moved: the option''s latest version is now version %', head_number using errcode = 'RT409';
    end if;
    if exists (select 1 from estimate_version v where v.company_id = new.company_id and v.project_id = new.project_id and v.state = 'accepted') then
      raise exception 'version_accepted: this project has an accepted version; changes go through a change order (T15)' using errcode = 'RT409';
    end if;
    if not exists (select 1 from project p where p.company_id = new.company_id and p.id = new.project_id and p.property_id = new.property_id) then
      raise exception 'a quote version is priced on its project''s property' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  -- UPDATE
  if old.state = 'accepted' then
    raise exception 'quote version % is accepted and never changes; a change makes a new version (invariant 2)', old.id
      using errcode = 'insufficient_privilege';
  end if;
  if (to_jsonb(new) - lifecycle) is distinct from (to_jsonb(old) - lifecycle) then
    raise exception 'quote version % content is frozen: a change makes a new version (invariant 2)', old.id
      using errcode = 'insufficient_privilege';
  end if;
  if old.state in ('returned', 'voided') then
    raise exception 'quote version % is %, which is final', old.id, old.state using errcode = 'insufficient_privilege';
  end if;
  if new.state = old.state then
    raise exception 'conflict: a quote version changes only by moving to another state' using errcode = 'RT409';
  end if;
  if not exists (select 1 from estimate_version_transitions() t where t.from_state = old.state and t.to_state = new.state) then
    raise exception 'conflict: a % version cannot become %', old.state, new.state using errcode = 'RT409';
  end if;

  if new.state = 'approved' then
    allowed := array['state', 'approved_by', 'approved_at', 'approved_snapshot_sha256', 'document_sha256', 'valid_until'];
  elsif new.state = 'accepted' then
    allowed := array['state', 'accepted_by', 'accepted_at', 'accepted_evidence_id', 'acceptance_key'];
  else
    allowed := array['state', 'state_reason', 'closed_by', 'closed_at'];
  end if;
  -- Every lifecycle column of an earlier stage stays as it was.
  if (to_jsonb(new) - allowed - array['revision', 'updated_at']) is distinct from (to_jsonb(old) - allowed - array['revision', 'updated_at']) then
    raise exception 'a move to % changes only its own fields', new.state using errcode = 'insufficient_privilege';
  end if;

  -- Approval and acceptance check the rest of the chain, so they take its locks first: a successor's insert or
  -- another option's acceptance either committed before these checks, or waits for this move to commit.
  if new.state in ('approved', 'accepted') then
    perform lock_quote_chain(old.project_id, old.option_id);
    if exists (select 1 from estimate_version s where s.company_id = old.company_id and s.supersedes_id = old.id) then
      raise exception 'superseded: a newer version of this option exists' using errcode = 'RT409';
    end if;
    if exists (select 1 from estimate_version a where a.company_id = old.company_id and a.project_id = old.project_id
                and a.state = 'accepted' and a.id <> old.id) then
      raise exception '%: another version of this project is accepted; changes go through a change order (T15)',
        case when new.state = 'approved' then 'version_accepted' else 'another_version_accepted' end using errcode = 'RT409';
    end if;
  end if;

  if new.state = 'approved' then
    if not is_active_member(old.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin approves a quote version (Dec. 15)' using errcode = 'insufficient_privilege';
    end if;
    if old.total_cents is null then
      raise exception 'total_unknown: a version with an unknown total cannot be approved' using errcode = 'RT409';
    end if;
    if new.approved_snapshot_sha256 is distinct from old.snapshot_sha256 then
      raise exception 'snapshot_changed: approval names the snapshot it approves' using errcode = 'RT409';
    end if;
    if not exists (select 1 from estimate_document d
                    where d.company_id = old.company_id and d.version_id = old.id and d.sha256 = new.document_sha256
                      and d.created_xact = current_xact()) then
      raise exception 'approval binds the customer document rendered in the approving transaction' using errcode = 'insufficient_privilege';
    end if;
    select (now() at time zone c.time_zone)::date into local_day from company c where c.id = old.company_id;
    if new.valid_until is distinct from (case when old.hold_days is null then null else local_day + old.hold_days end) then
      raise exception 'valid_until is the approval day plus the frozen price-hold days (CLK-10), or unset with them' using errcode = 'check_violation';
    end if;
    new.approved_by := app_user_id();
    new.approved_at := now();
  elsif new.state = 'accepted' then
    if not is_active_member(old.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin records an acceptance' using errcode = 'insufficient_privilege';
    end if;
    select (now() at time zone c.time_zone)::date into local_day from company c where c.id = old.company_id;
    if old.valid_until is null then
      raise exception 'validity_unknown: price-hold days are unset (CLK-10), so this version cannot be accepted' using errcode = 'RT409';
    end if;
    if local_day > old.valid_until then
      raise exception 'expired: the price was valid until %', old.valid_until using errcode = 'RT409';
    end if;
    select * into ev from evidence e where e.company_id = old.company_id and e.id = new.accepted_evidence_id;
    if not found then
      raise exception 'the acceptance evidence is not in this company' using errcode = 'foreign_key_violation';
    end if;
    if ev.kind <> 'quote_acceptance' or ev.capability_mode not in ('manual', 'live') or ev.subject_table is distinct from 'estimate_version'
       or ev.subject_id is distinct from old.id::text or (ev.detail ->> 'documentSha256') is distinct from old.document_sha256 then
      raise exception 'acceptance needs manual or live evidence about this version and its document hash (invariant 10)'
        using errcode = 'insufficient_privilege';
    end if;
    new.accepted_by := app_user_id();
    new.accepted_at := now();
  else
    if not is_active_member(old.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin returns or voids a quote version' using errcode = 'insufficient_privilege';
    end if;
    new.closed_by := app_user_id();
    new.closed_at := now();
  end if;
  return new;
end
$$;
create trigger estimate_version_guard before insert or update or delete on estimate_version
  for each row execute function estimate_version_guard();
create trigger estimate_version_revision before update on estimate_version for each row execute function bump_revision();
create trigger estimate_version_no_truncate before truncate on estimate_version for each statement execute function append_only();
create trigger estimate_version_audit after insert or update on estimate_version
  for each row execute function audit_row_except('snapshot_json', 'customer_json', 'view_estimate', 'view_internal');

-- ---------- pins: the measurements and price events a version was priced from, written only with it ----------
create table estimate_version_measurement (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  version_id uuid not null,
  measurement_id uuid not null,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, version_id, measurement_id),
  foreign key (company_id, version_id) references estimate_version (company_id, id),
  foreign key (company_id, measurement_id) references measurement (company_id, id)
);

create table estimate_version_price_event (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  version_id uuid not null,
  price_event_id uuid not null,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, version_id, price_event_id),
  foreign key (company_id, version_id) references estimate_version (company_id, id),
  foreign key (company_id, price_event_id) references price_event (company_id, id)
);

create function estimate_pin_guard() returns trigger
  language plpgsql
  as $$
declare
  v_state quote_version_state;
  v_xact bigint;
  v_property uuid;
  m_property uuid;
begin
  select v.state, v.created_xact, v.property_id into v_state, v_xact, v_property
    from estimate_version v where v.company_id = new.company_id and v.id = new.version_id;
  if not found then
    raise exception 'a pin names a quote version in its own company' using errcode = 'foreign_key_violation';
  end if;
  if v_state <> 'draft' or v_xact <> current_xact() then
    raise exception 'pins are written only with their version, in the transaction that prepares it' using errcode = 'insufficient_privilege';
  end if;
  if tg_table_name = 'estimate_version_measurement' then
    select m.property_id into m_property from measurement m where m.company_id = new.company_id and m.id = (to_jsonb(new) ->> 'measurement_id')::uuid;
    if not found then
      raise exception 'a pinned measurement is in the version''s company' using errcode = 'foreign_key_violation';
    end if;
    if m_property <> v_property then
      raise exception 'a pinned measurement belongs to the version''s property' using errcode = 'check_violation';
    end if;
  end if;
  new.created_at := now();
  return new;
end
$$;
create trigger estimate_version_measurement_guard before insert on estimate_version_measurement for each row execute function estimate_pin_guard();
create trigger estimate_version_measurement_append_only before update or delete on estimate_version_measurement for each row execute function append_only();
create trigger estimate_version_measurement_no_truncate before truncate on estimate_version_measurement for each statement execute function append_only();
create trigger estimate_version_measurement_audit after insert on estimate_version_measurement for each row execute function audit_row();
create trigger estimate_version_price_event_guard before insert on estimate_version_price_event for each row execute function estimate_pin_guard();
create trigger estimate_version_price_event_append_only before update or delete on estimate_version_price_event for each row execute function append_only();
create trigger estimate_version_price_event_no_truncate before truncate on estimate_version_price_event for each statement execute function append_only();
create trigger estimate_version_price_event_audit after insert on estimate_version_price_event for each row execute function audit_row();

-- ---------- estimate_document: the customer PDF, rendered once at approval and stored byte for byte ----------
-- The bytes live here (bytea), so pg_dump, the nightly backup and the restore reconcile cover them unchanged.
create table estimate_document (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  version_id uuid not null,
  kind text not null default 'customer_quote' check (kind = 'customer_quote'),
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
  unique (company_id, version_id),
  foreign key (company_id, version_id) references estimate_version (company_id, id),
  constraint document_json_hash check (document_json_sha256 = encode(sha256(convert_to(document_json, 'UTF8')), 'hex')),
  constraint pdf_shape check (octet_length(pdf) between 5 and 2000000 and substring(pdf from 1 for 5) = '\x255044462d'::bytea),
  constraint pdf_size check (byte_size = octet_length(pdf)),
  constraint pdf_hash check (sha256 = encode(sha256(pdf), 'hex'))
);

create function estimate_document_guard() returns trigger
  language plpgsql
  as $$
declare
  v_state quote_version_state;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin renders the customer document, at approval' using errcode = 'insufficient_privilege';
  end if;
  select v.state into v_state from estimate_version v where v.company_id = new.company_id and v.id = new.version_id;
  if not found then
    raise exception 'a customer document belongs to a quote version in its own company' using errcode = 'foreign_key_violation';
  end if;
  if v_state <> 'draft' then
    raise exception 'the customer document is rendered once, while its version is being approved' using errcode = 'insufficient_privilege';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
create trigger estimate_document_guard before insert on estimate_document for each row execute function estimate_document_guard();
create trigger estimate_document_append_only before update or delete on estimate_document for each row execute function append_only();
create trigger estimate_document_no_truncate before truncate on estimate_document for each statement execute function append_only();
create trigger estimate_document_audit after insert on estimate_document for each row execute function audit_row_except('pdf', 'document_json');

-- ---------- row-level security ----------
do $$
declare t text;
begin
  foreach t in array array['estimate_option', 'estimate_version', 'estimate_version_measurement', 'estimate_version_price_event', 'estimate_document'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = app_company_id()) with check (company_id = app_company_id())', t);
  end loop;
end
$$;

-- ---------- what the runtime role may do: no delete or truncate anywhere; updates only on lifecycle columns ----------
grant select, insert on estimate_option, estimate_version_measurement, estimate_version_price_event, estimate_document to rooftec_app;
grant select, insert on estimate_version to rooftec_app;
grant update (state, state_reason, approved_snapshot_sha256, document_sha256, valid_until, accepted_evidence_id, acceptance_key)
  on estimate_version to rooftec_app;
