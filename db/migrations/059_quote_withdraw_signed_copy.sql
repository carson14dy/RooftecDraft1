-- A31b (the quote engine, migration lane spare 059): a preparer withdraws a quote version that waits for approval, the approver
-- types the valid-until date, and the signed copy of a sent quote version is kept.
--
-- * No new enum value (a value added in a file cannot be used in that file's transaction): a withdrawal is the existing
--   draft -> returned move with estimate_version.withdrawn = true. VERSION_TRANSITIONS does not change.
-- * The guard below starts from pg_get_functiondef('estimate_version_guard') on a fully migrated database (026 patched it, 037
--   substituted into it). Three changes: `withdrawn` is a lifecycle column and is writable only by the draft -> returned move,
--   by the version's own preparer (app_user_id() = prepared_by), on a quote version (amends_id is null); the approve branch
--   takes a valid_until on or after the approval's local day instead of forcing approval day + hold days, and a null stays
--   allowed only while hold days are unset; the return branch keeps its role check for a plain return.
-- * closed_fields (014) already requires a non-blank state_reason for `returned`, so a withdrawal carries one (the route
--   writes the typed reason or "Withdrawn by the preparer").

alter table estimate_version add column withdrawn boolean not null default false;
grant update (withdrawn) on estimate_version to rooftec_app;
alter table estimate_version add constraint withdrawn_is_returned check (not withdrawn or state = 'returned');
alter table estimate_version add constraint withdrawn_is_quote check (not withdrawn or amends_id is null);

-- A typed valid-until needs no hold days; it is still set only by the approval (the guard), so it needs an approval.
alter table estimate_version drop constraint valid_until_needs_hold;
alter table estimate_version add constraint valid_until_needs_approval check (valid_until is null or approved_at is not null);

create or replace function estimate_version_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
declare
  lifecycle constant text[] := array['state', 'state_reason', 'approved_by', 'approved_at', 'approved_snapshot_sha256',
    'document_sha256', 'valid_until', 'accepted_by', 'accepted_at', 'accepted_evidence_id', 'acceptance_key',
    'closed_by', 'closed_at', 'withdrawn', 'issued_by', 'issued_at', 'issued_delivery_id', 'revision', 'updated_at'];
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
       or new.issued_by is not null or new.issued_at is not null or new.issued_delivery_id is not null or new.withdrawn then
      raise exception 'a quote version starts as a draft with no approval, issue, acceptance or closing' using errcode = 'insufficient_privilege';
    end if;
    if not is_active_member(new.company_id, array['owner_admin', 'estimator', 'project_manager']::member_role[]) then
      raise exception 'only an active Owner/Admin, Project manager or Estimator prepares a quote version' using errcode = 'insufficient_privilege';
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
                          and m.role in ('estimator', 'project_manager') and m.internal_cost_grant) then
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
    if new.state = 'returned' then
      allowed := allowed || array['withdrawn'];
    end if;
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
    if not is_active_member(old.company_id, (case when old.amends_id is null then array['owner_admin', 'project_manager'] else array['owner_admin'] end)::member_role[]) then
      raise exception 'only an active Owner, Admin or Project manager approves a quote version; a change-order version is approved by the Owner or an Admin' using errcode = 'insufficient_privilege';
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
    -- A typed date is on or after the approval's local day (question 4); with none typed it stays null only while hold days are
    -- unset (CLK-10). The server fills the default, approval day plus the frozen hold days, in the same statement.
    if new.valid_until is null then
      if old.hold_days is not null then
        raise exception 'valid_until is the approval day plus the frozen price-hold days (CLK-10) or a typed date; it is unset only while hold days are unset' using errcode = 'check_violation';
      end if;
    elsif new.valid_until < local_day then
      raise exception 'valid_until is on or after the approval day' using errcode = 'check_violation';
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
    if new.withdrawn and (new.state <> 'returned' or old.state <> 'draft' or old.amends_id is not null) then
      raise exception 'a withdrawal is a quote version returned from a draft by its preparer' using errcode = 'insufficient_privilege';
    end if;
    if new.withdrawn then
      -- The preparer withdraws his own version while it waits for approval; nobody else, and never a change-order version.
      if app_user_id() is distinct from old.prepared_by
         or not is_active_member(old.company_id, array['owner_admin', 'estimator', 'project_manager']::member_role[]) then
        raise exception 'only the active preparer of a quote version withdraws it' using errcode = 'insufficient_privilege';
      end if;
    elsif not is_active_member(old.company_id, (case when new.state = 'returned' and old.amends_id is null then array['owner_admin', 'project_manager'] else array['owner_admin'] end)::member_role[]) then
      raise exception 'only an active Owner, Admin or Project manager returns a quote version; only the Owner or an Admin voids a version, returns a change order or records a decline' using errcode = 'insufficient_privilege';
    end if;
    new.closed_by := app_user_id();
    new.closed_at := now();
  end if;
  return new;
end
$$;

-- ---------- quote_signed_copy (append-only): the signed copy of a sent quote version ----------
create table quote_signed_copy (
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

create function quote_signed_copy_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v estimate_version%rowtype;
begin
  select * into v from estimate_version x where x.company_id = new.company_id and x.id = new.version_id;
  if not found then
    raise exception 'a signed copy belongs to a quote version in its own company' using errcode = 'foreign_key_violation';
  end if;
  -- The Owner or an Admin, or the member who handed this version over (never the General contractor or Crew).
  if not (is_active_member(new.company_id, array['owner_admin']::member_role[])
          or (is_active_member(new.company_id, array['estimator', 'project_manager']::member_role[])
              and exists (select 1 from delivery d where d.company_id = new.company_id and d.version_id = new.version_id
                             and d.handed_by = app_user_id()))) then
    raise exception 'only an active Owner/Admin or the member who handed this quote over records its signed copy' using errcode = 'insufficient_privilege';
  end if;
  if v.amends_id is not null or v.state not in ('approved', 'issued') then
    raise exception 'version_closed: only an approved or issued quote version takes a signed copy' using errcode = 'RT409';
  end if;
  if new.document_sha256 is distinct from v.document_sha256 then
    raise exception 'document_changed: the signed copy names this version''s document' using errcode = 'RT409';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function quote_signed_copy_guard() from public;

alter table quote_signed_copy enable row level security;
alter table quote_signed_copy force row level security;
create policy tenant on quote_signed_copy using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on quote_signed_copy to rooftec_app;

create trigger quote_signed_copy_guard before insert on quote_signed_copy for each row execute function quote_signed_copy_guard();
create trigger quote_signed_copy_append_only before update or delete on quote_signed_copy for each row execute function append_only();
create trigger quote_signed_copy_no_truncate before truncate on quote_signed_copy for each statement execute function append_only();
create trigger quote_signed_copy_audit after insert on quote_signed_copy for each row execute function audit_row_except('bytes');
create trigger refuse_link_writes before insert or update or delete on quote_signed_copy for each statement execute function refuse_link_writes();
