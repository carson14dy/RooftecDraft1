-- T15 (P05): change orders. Rules (D1, signed 2026-11-16):
--   * A change order is a new version of the accepted option that names its root in amends_id. The root, its documents,
--     its agreement, work order and material order never change; the contract version is the accepted version with the
--     highest number among the root and the versions that amend it.
--   * The project keeps one accepted root (the index below); accepted changes are not roots.
--   * A change amends an accepted root whose agreement is executed, is prepared by Owner/Admin or Estimator, is approved
--     with its own customer document (kind change_order) and is accepted only on manual evidence that names the returned
--     signed file (change_order_return_file). Simulated or live evidence never counts here.
--   * The change_order row is written in its version's transaction (a deferred check enforces it) and is append-only.
--   * No agreement, clock or hold belongs to a change order. CLK-10 stays unset in production: an unset price hold blocks
--     every acceptance here, as it does for a first quote.
-- Money is integer cents in bigint. Errors: RT409 for a conflict with current state, 42501 for what is never allowed.

-- ---------- estimate_version.amends_id: a content column, frozen like the rest ----------
alter table estimate_version add column amends_id uuid;
alter table estimate_version add constraint estimate_version_amends_fk
  foreign key (company_id, amends_id) references estimate_version (company_id, id);
alter table estimate_version add constraint amends_not_self check (amends_id is distinct from id);
create index estimate_version_amends_idx on estimate_version (company_id, amends_id);

-- ---------- one accepted root per project (009's index covered every accepted version) ----------
drop index estimate_version_one_accepted;
create unique index estimate_version_one_accepted_root on estimate_version (company_id, project_id)
  where state = 'accepted' and amends_id is null;

-- ---------- the contract version, its total and supersession ----------
-- The accepted version with the highest number among the agreement's version and the versions that amend it.
create function agreement_contract_version(p_company uuid, p_agreement uuid) returns uuid
  language sql stable set search_path = public, pg_temp
  as $$ select v.id from agreement a
          join estimate_version v on v.company_id = a.company_id and (v.id = a.version_id or v.amends_id = a.version_id)
         where a.company_id = p_company and a.id = p_agreement and v.state = 'accepted'
         order by v.number desc limit 1 $$;
revoke all on function agreement_contract_version(uuid, uuid) from public;
grant execute on function agreement_contract_version(uuid, uuid) to rooftec_app;

create function contract_total_cents(p_company uuid, p_agreement uuid) returns bigint
  language sql stable set search_path = public, pg_temp
  as $$ select v.total_cents from estimate_version v
         where v.company_id = p_company and v.id = agreement_contract_version(p_company, p_agreement) $$;
revoke all on function contract_total_cents(uuid, uuid) from public;
grant execute on function contract_total_cents(uuid, uuid) to rooftec_app;

-- A successor makes a version superseded, except where the version is accepted and every direct successor amends its
-- root: a change order does not supersede the contract it changes (the domain twin is versionIsSuperseded).
create function version_is_superseded(p_company uuid, p_version uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$ select exists (select 1 from estimate_version s where s.company_id = p_company and s.supersedes_id = p_version)
            and not coalesce((select v.state = 'accepted'
                                and not exists (select 1 from estimate_version s
                                                 where s.company_id = p_company and s.supersedes_id = v.id
                                                   and s.amends_id is distinct from coalesce(v.amends_id, v.id))
                                from estimate_version v where v.company_id = p_company and v.id = p_version), false) $$;
revoke all on function version_is_superseded(uuid, uuid) from public;
grant execute on function version_is_superseded(uuid, uuid) to rooftec_app;

-- F-A with change orders: an accepted version counts against p_except unless it is p_except's own contract lineage (the
-- same option and the same root). Another option, or a successor that is not a change, still counts; null counts all.
create or replace function project_has_accepted_version(p_company uuid, p_project uuid, p_except uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$ select exists (select 1 from estimate_version a
                        where a.company_id = p_company and a.project_id = p_project and a.state = 'accepted' and a.id is distinct from p_except
                          and not exists (select 1 from estimate_version e
                                           where e.company_id = p_company and e.id = p_except and e.option_id = a.option_id
                                             and coalesce(e.amends_id, e.id) = coalesce(a.amends_id, a.id))) $$;
revoke all on function project_has_accepted_version(uuid, uuid, uuid) from public;
grant execute on function project_has_accepted_version(uuid, uuid, uuid) to rooftec_app;

-- ---------- change_order (append-only): the money and reason of one change version ----------
create table change_order (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  option_id uuid not null,
  version_id uuid not null,
  root_version_id uuid not null,
  base_version_id uuid not null,                           -- the contract version when the change was prepared
  kind text not null check (kind in ('scope', 'price', 'hidden_condition', 'credit')),
  reason text not null check (length(trim(reason)) between 1 and 1000),
  mid_install boolean not null,
  old_total_cents bigint not null check (old_total_cents > 0),
  new_total_cents bigint not null check (new_total_cents > 0),
  change_cents bigint not null,
  change_lines jsonb not null default '[]' check (jsonb_typeof(change_lines) = 'array' and jsonb_array_length(change_lines) between 0 and 50),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, version_id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, project_id, option_id) references estimate_option (company_id, project_id, id),
  foreign key (company_id, version_id) references estimate_version (company_id, id),
  foreign key (company_id, root_version_id) references estimate_version (company_id, id),
  foreign key (company_id, base_version_id) references estimate_version (company_id, id),
  constraint totals_add_up check (old_total_cents + change_cents = new_total_cents)
);

create function change_order_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v estimate_version%rowtype;
  a agreement%rowtype;
  base_total bigint;
  line jsonb;
  line_sum bigint := 0;
  line_count integer := 0;
begin
  if not is_active_member(new.company_id, array['owner_admin', 'estimator']::member_role[]) then
    raise exception 'only an active Owner/Admin or Estimator records a change order' using errcode = 'insufficient_privilege';
  end if;
  select * into v from estimate_version x where x.company_id = new.company_id and x.id = new.version_id;
  if not found then
    raise exception 'a change order belongs to a quote version in its own company' using errcode = 'foreign_key_violation';
  end if;
  if v.amends_id is null then
    raise exception 'a change order belongs to a version that amends another' using errcode = 'check_violation';
  end if;
  if v.created_xact is distinct from current_xact() then
    raise exception 'a change order is written with its version, in the same transaction' using errcode = 'insufficient_privilege';
  end if;
  if new.project_id is distinct from v.project_id or new.option_id is distinct from v.option_id or new.root_version_id is distinct from v.amends_id then
    raise exception 'a change order names its version''s project, option and root' using errcode = 'check_violation';
  end if;
  select * into a from agreement g where g.company_id = new.company_id and g.version_id = v.amends_id and g.state = 'executed' limit 1;
  if not found then
    raise exception 'change_needs_executed_agreement: a change order needs the executed agreement of the version it amends' using errcode = 'RT409';
  end if;
  if new.base_version_id is distinct from agreement_contract_version(new.company_id, a.id) then
    raise exception 'contract_version_moved: the contract changed since this change was prepared' using errcode = 'RT409';
  end if;
  select b.total_cents into base_total from estimate_version b where b.company_id = new.company_id and b.id = new.base_version_id;
  if new.old_total_cents is distinct from base_total then
    raise exception 'the old total is the contract version''s total, computed by the database' using errcode = 'insufficient_privilege';
  end if;
  if v.total_cents is null then
    raise exception 'total_unknown: a change with an unknown total cannot be recorded' using errcode = 'RT409';
  end if;
  if new.new_total_cents is distinct from v.total_cents then
    raise exception 'the new total is the change version''s total, computed by the database' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(new.change_lines) is distinct from 'array' then
    raise exception 'change lines are a list' using errcode = 'check_violation';
  end if;
  for line in select e from jsonb_array_elements(new.change_lines) e loop
    if jsonb_typeof(line) <> 'object'
       or (select array_agg(k order by k) from jsonb_object_keys(line) k) is distinct from array['cents', 'text']
       or jsonb_typeof(line -> 'text') <> 'string' or length(trim(line ->> 'text')) not between 1 and 500
       or jsonb_typeof(line -> 'cents') <> 'string' or (line ->> 'cents') !~ '^-?[1-9][0-9]{0,15}$' then
      raise exception 'each change line is a text of 1 to 500 characters and a non-zero whole number of cents' using errcode = 'check_violation';
    end if;
    line_sum := line_sum + (line ->> 'cents')::bigint;
    line_count := line_count + 1;
  end loop;
  if line_count > 0 and line_sum <> new.change_cents then
    raise exception 'lines_mismatch: the change lines do not add up to the change' using errcode = 'RT409';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function change_order_guard() from public;

alter table change_order enable row level security;
alter table change_order force row level security;
create policy tenant on change_order using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on change_order to rooftec_app;

create trigger change_order_guard before insert on change_order for each row execute function change_order_guard();
create trigger change_order_append_only before update or delete on change_order for each row execute function append_only();
create trigger change_order_no_truncate before truncate on change_order for each statement execute function append_only();
create trigger change_order_audit after insert on change_order for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on change_order for each statement execute function refuse_link_writes();

-- A change version commits only with its change_order row.
create function change_order_commit_check() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if (select count(*) from change_order c where c.company_id = new.company_id and c.version_id = new.id) <> 1 then
    raise exception 'change_order_missing: a change version is saved with its change order' using errcode = 'RT409';
  end if;
  return null;
end
$$;
revoke all on function change_order_commit_check() from public;
create constraint trigger change_order_commit_check after insert on estimate_version deferrable initially deferred
  for each row when (new.amends_id is not null) execute function change_order_commit_check();

-- ---------- estimate_version_guard: 014's guard carried forward whole; only the insert-branch F-A check changes ----------
-- A version with amends_id needs an accepted root with an executed agreement; others keep the one-accepted-version rule.
-- The "(T15)" suffix is gone from the messages; the codes are unchanged.
create or replace function estimate_version_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  lifecycle constant text[] := array['state', 'state_reason', 'approved_by', 'approved_at', 'approved_snapshot_sha256',
    'document_sha256', 'valid_until', 'accepted_by', 'accepted_at', 'accepted_evidence_id', 'acceptance_key',
    'closed_by', 'closed_at', 'issued_by', 'issued_at', 'issued_delivery_id', 'revision', 'updated_at'];
  allowed text[];
  head_id uuid;
  head_number integer;
  local_day date;
  ev evidence%rowtype;
  dlv delivery%rowtype;
  r estimate_version%rowtype;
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
       or new.acceptance_key is not null or new.closed_by is not null or new.closed_at is not null
       or new.issued_by is not null or new.issued_at is not null or new.issued_delivery_id is not null then
      raise exception 'a quote version starts as a draft with no approval, issue, acceptance or closing' using errcode = 'insufficient_privilege';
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
    if new.amends_id is null then
      if project_has_accepted_version(new.company_id, new.project_id, null) then
        raise exception 'version_accepted: this project has an accepted version; changes go through a change order' using errcode = 'RT409';
      end if;
    else
      -- A change order amends the accepted root of an executed agreement (D1, signed 2026-11-16): same project and option.
      select * into r from estimate_version x where x.company_id = new.company_id and x.id = new.amends_id;
      if not found or r.state <> 'accepted' or r.amends_id is not null then
        raise exception 'change_needs_accepted_root: a change order amends the accepted version of an executed agreement' using errcode = 'RT409';
      end if;
      if r.project_id <> new.project_id or r.option_id <> new.option_id then
        raise exception 'a change order amends a version of its own project and option' using errcode = 'check_violation';
      end if;
      if not exists (select 1 from agreement g where g.company_id = new.company_id and g.version_id = r.id and g.state = 'executed') then
        raise exception 'change_needs_executed_agreement: a change order needs the executed agreement of the version it amends' using errcode = 'RT409';
      end if;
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
  if old.state in ('returned', 'voided', 'declined') then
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
  elsif new.state = 'issued' then
    allowed := array['state', 'issued_by', 'issued_at', 'issued_delivery_id'];
  elsif new.state = 'accepted' then
    allowed := array['state', 'accepted_by', 'accepted_at', 'accepted_evidence_id', 'acceptance_key'];
  else
    allowed := array['state', 'state_reason', 'closed_by', 'closed_at'];
  end if;
  -- Every lifecycle column of an earlier stage stays as it was.
  if (to_jsonb(new) - allowed - array['revision', 'updated_at']) is distinct from (to_jsonb(old) - allowed - array['revision', 'updated_at']) then
    raise exception 'a move to % changes only its own fields', new.state using errcode = 'insufficient_privilege';
  end if;

  -- Approval, issue, acceptance and decline check the rest of the chain, so they take its locks first: a successor's
  -- insert or another option's acceptance either committed before these checks, or waits for this move to commit.
  if new.state in ('approved', 'issued', 'accepted', 'declined') then
    perform lock_quote_chain(old.project_id, old.option_id);
  end if;
  if new.state in ('approved', 'issued', 'accepted') then
    if exists (select 1 from estimate_version s where s.company_id = old.company_id and s.supersedes_id = old.id) then
      raise exception 'superseded: a newer version of this option exists' using errcode = 'RT409';
    end if;
    if project_has_accepted_version(old.company_id, old.project_id, old.id) then
      raise exception '%: another version of this project is accepted; changes go through a change order',
        case when new.state = 'accepted' then 'another_version_accepted' else 'version_accepted' end using errcode = 'RT409';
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
  elsif new.state = 'issued' then
    -- A confirmed manual delivery of this version's quote, or of an agreement bound to it, in this transaction.
    if not is_active_member(old.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin records a version as issued' using errcode = 'insufficient_privilege';
    end if;
    select * into dlv from delivery x where x.company_id = old.company_id and x.id = new.issued_delivery_id;
    if not found or dlv.status <> 'sent' or dlv.capability_mode not in ('manual', 'live') or dlv.sent_xact is distinct from current_xact()
       or dlv.version_id <> old.id
       or not ((dlv.purpose = 'quote' and dlv.files @> jsonb_build_array(jsonb_build_object('kind', 'customer_quote', 'sha256', old.document_sha256)))
               or (dlv.purpose in ('agreement', 'reminder') and exists (
                     select 1 from agreement ag where ag.company_id = dlv.company_id and ag.id = dlv.agreement_id and ag.version_id = old.id
                        and dlv.files @> jsonb_build_array(jsonb_build_object('kind', 'contract', 'sha256', ag.contract_sha256))))) then
      raise exception 'a version is issued by a manual delivery of its quote or agreement, confirmed as sent in this transaction'
        using errcode = 'insufficient_privilege';
    end if;
    new.issued_by := app_user_id();
    new.issued_at := now();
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
      raise exception 'only an active Owner/Admin returns or voids a quote version, or records its decline' using errcode = 'insufficient_privilege';
    end if;
    new.closed_by := app_user_id();
    new.closed_at := now();
  end if;
  return new;
end
$$;
revoke all on function estimate_version_guard() from public;

-- ---------- accepting a change: manual evidence naming the returned signed file ----------
-- Its name sorts before estimate_version_guard, so it runs first. CLK-10 (validity_unknown), expiry and the Owner/Admin
-- check stay in estimate_version_guard. An update of an already accepted version is that guard's 42501, so it is not here.
create function estimate_version_change_accept_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  ev evidence%rowtype;
  a agreement%rowtype;
begin
  perform lock_quote_chain(old.project_id, old.option_id);
  select * into a from agreement g where g.company_id = old.company_id and g.version_id = old.amends_id and g.state = 'executed' limit 1;
  if not found then
    raise exception 'change_needs_executed_agreement: the agreement this change amends is not executed' using errcode = 'RT409';
  end if;
  select * into ev from evidence e where e.company_id = old.company_id and e.id = new.accepted_evidence_id;
  if not found
     or ev.kind <> 'quote_acceptance' or ev.capability_mode <> 'manual' or ev.subject_table is distinct from 'estimate_version'
     or ev.subject_id is distinct from old.id::text or (ev.detail ->> 'documentSha256') is distinct from old.document_sha256
     or not exists (select 1 from change_order_return_file f
                     where f.company_id = old.company_id and f.id::text = (ev.detail ->> 'returnFileId')
                       and f.version_id = old.id and f.document_sha256 = old.document_sha256) then
    raise exception 'change_evidence_missing: a change is accepted on manual evidence that names the returned signed file of this version''s document'
      using errcode = 'RT409';
  end if;
  if (select c.base_version_id from change_order c where c.company_id = old.company_id and c.version_id = old.id)
     is distinct from agreement_contract_version(old.company_id, a.id) then
    raise exception 'contract_version_moved: the contract changed since this change was prepared' using errcode = 'RT409';
  end if;
  return new;
end
$$;
revoke all on function estimate_version_change_accept_guard() from public;
create trigger estimate_version_change_accept_guard before update on estimate_version for each row
  when (new.state = 'accepted' and old.state <> 'accepted' and old.amends_id is not null) execute function estimate_version_change_accept_guard();

-- ---------- estimate_document: a change order has its own customer document ----------
alter table estimate_document drop constraint estimate_document_kind_check;
alter table estimate_document add constraint estimate_document_kind_check check (kind in ('customer_quote', 'change_order'));

create function estimate_document_kind_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v_amends uuid;
  d jsonb;
begin
  select v.amends_id into v_amends from estimate_version v where v.company_id = new.company_id and v.id = new.version_id;
  if not found then
    return new;  -- estimate_document_guard names the missing version
  end if;
  if (new.kind = 'change_order') is distinct from (v_amends is not null) then
    raise exception 'a change version has a change-order document and any other version a customer quote' using errcode = 'check_violation';
  end if;
  if new.kind = 'change_order' then
    begin
      d := new.document_json::jsonb;
    exception when others then
      raise exception 'the stored document is not JSON' using errcode = 'check_violation';
    end;
    if jsonb_typeof(d) <> 'object' or d ->> 'schema' is distinct from 'rooftec.change-order/1' or d -> 'number' is distinct from 'null'::jsonb then
      raise exception 'the stored schema and number are the ones the database computes' using errcode = 'insufficient_privilege';
    end if;
    -- Nothing internal prints on a customer document (R8, C.2): the 018 backstop, here for the change order.
    if new.document_json ~ ('"(labor|unitPrice|extended|materials|directCost|overhead|margin|floor|impliedMargin|impliedMarginNetOfExcise'
                            '|excise|overheadOverride|overheadPct|marginPct|laborOverrides|steepAddOns|floorCheck|priceEventIds'
                            '|reference|capabilityMode|capability_mode|mode)"[[:space:]]*:')
       or new.document_json ~* 'simulated'
       or new.document_json ~ '(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-[0-9]' then
      raise exception 'internal_figure: a customer document carries no cost, margin, reference, mode, constant ID or the word "simulated" anywhere (owner text included)'
        using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end
$$;
revoke all on function estimate_document_kind_guard() from public;
create trigger estimate_document_kind_guard before insert on estimate_document for each row execute function estimate_document_kind_guard();

-- ---------- change_order_return_file (append-only): the signed change order, returned ----------
create table change_order_return_file (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  version_id uuid not null,
  method text not null check (method in ('pdf_returned', 'field_form_photo', 'paper_in_person')),
  media_type text not null check (media_type in ('application/pdf', 'image/jpeg', 'image/png')),
  bytes bytea not null,
  byte_size integer not null check (byte_size between 5 and 50000000),  -- PHO-3, the largest single photo
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  document_sha256 text not null check (document_sha256 ~ '^[0-9a-f]{64}$'),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, version_id, sha256),
  foreign key (company_id, version_id) references estimate_version (company_id, id),
  constraint file_magic check (
    (media_type = 'application/pdf' and substring(bytes from 1 for 5) = '\x255044462d'::bytea)
    or (media_type = 'image/jpeg' and substring(bytes from 1 for 3) = '\xffd8ff'::bytea)
    or (media_type = 'image/png' and substring(bytes from 1 for 8) = '\x89504e470d0a1a0a'::bytea)),
  constraint file_size check (byte_size = octet_length(bytes)),
  constraint file_hash check (sha256 = encode(sha256(bytes), 'hex'))
);

create function change_order_return_file_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v estimate_version%rowtype;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin records a returned change order' using errcode = 'insufficient_privilege';
  end if;
  select * into v from estimate_version x where x.company_id = new.company_id and x.id = new.version_id;
  if not found then
    raise exception 'a returned file belongs to a quote version in its own company' using errcode = 'foreign_key_violation';
  end if;
  if v.amends_id is null or v.state not in ('approved', 'issued') then
    raise exception 'change_closed: only an approved or issued change order takes a returned file' using errcode = 'RT409';
  end if;
  if new.document_sha256 is distinct from v.document_sha256 then
    raise exception 'document_changed: the returned file names this version''s document' using errcode = 'RT409';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function change_order_return_file_guard() from public;

alter table change_order_return_file enable row level security;
alter table change_order_return_file force row level security;
create policy tenant on change_order_return_file using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on change_order_return_file to rooftec_app;

create trigger change_order_return_file_guard before insert on change_order_return_file for each row execute function change_order_return_file_guard();
create trigger change_order_return_file_append_only before update or delete on change_order_return_file for each row execute function append_only();
create trigger change_order_return_file_no_truncate before truncate on change_order_return_file for each statement execute function append_only();
create trigger change_order_return_file_audit after insert on change_order_return_file for each row execute function audit_row_except('bytes');
create trigger refuse_link_writes before insert or update or delete on change_order_return_file for each statement execute function refuse_link_writes();

-- ---------- a change order has no agreement ----------
create function agreement_not_on_change_order() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if exists (select 1 from estimate_version v where v.company_id = new.company_id and v.id = new.version_id and v.amends_id is not null) then
    raise exception 'change_order_has_no_agreement: a change order changes the executed agreement; it has none of its own' using errcode = 'RT409';
  end if;
  return new;
end
$$;
revoke all on function agreement_not_on_change_order() from public;
create trigger agreement_not_on_change_order before insert on agreement for each row execute function agreement_not_on_change_order();

-- ---------- a change order is never delivered as a quote ----------
-- A change version carries a change-order document, not a quote. Its delivery waits for A12a (a change order stays a practice
-- copy handed over in person, questions 35 and 47), so a delivery of purpose 'quote' on a version that amends one is refused
-- (A9 review F1). The route answers first with the same code.
create function delivery_not_change_quote() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if new.purpose = 'quote' and exists (
    select 1 from estimate_version v where v.company_id = new.company_id and v.id = new.version_id and v.amends_id is not null
  ) then
    raise exception 'change_not_a_quote: a change order is not sent as a quote' using errcode = 'RT409';
  end if;
  return new;
end
$$;
revoke all on function delivery_not_change_quote() from public;
create trigger delivery_not_change_quote before insert on delivery for each row execute function delivery_not_change_quote();
