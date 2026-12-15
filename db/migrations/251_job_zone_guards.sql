-- 251: three guards read the zone where a row belongs to a job or an area (A60e).
--
-- estimate_version_guard (the approval day and the acceptance day) and delivery_guard (a link's expiry day at insert, and the day its
-- link expires at handoff) read the project's zone: its area's, else the company's (the order A60c's job zone uses, server/projects.ts).
-- canvass_event_guard (a peddler licence's expiry day) reads the zone of the area the event is tagged with (migration 181), else the
-- company's. A project or event with no area, and a company with a single area on its own zone, read exactly what they read before.
--
-- Kept on the company zone, by decision: commission_rate_guard, completion_record_guard, pilot_record_guard, the agreement's time_zone_mismatch
-- check (CLK-1), deadline_clock_guard, work_day_guard, material_day_guard. Three readers of a quote's valid_until or a link's expiry day follow the
-- job too (delivery_recheck, link_paper_current, agreement_guard's expired check): their definitions are at the end of this file.
--
-- The three functions below are the definitions as of migration 220, each with only its zone expression changed.

create function area_time_zone(p_company uuid, p_area uuid) returns text
  language sql stable set search_path = public, pg_temp
  as $$ select coalesce((select a.time_zone from area a where a.company_id = p_company and a.id = p_area),
                        (select c.time_zone from company c where c.id = p_company)) $$;
create function project_time_zone(p_company uuid, p_project uuid) returns text
  language sql stable set search_path = public, pg_temp
  as $$ select area_time_zone(p_company, (select p.area_id from project p where p.company_id = p_company and p.id = p_project)) $$;
revoke all on function area_time_zone(uuid, uuid), project_time_zone(uuid, uuid) from public;
grant execute on function area_time_zone(uuid, uuid), project_time_zone(uuid, uuid) to rooftec_app;

CREATE OR REPLACE FUNCTION public.estimate_version_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    select (now() at time zone project_time_zone(old.company_id, old.project_id))::date into local_day;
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
    select (now() at time zone project_time_zone(old.company_id, old.project_id))::date into local_day;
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
$function$;

CREATE OR REPLACE FUNCTION public.delivery_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  moving constant text[] := array['status', 'suppressed_reason', 'failed_reason', 'sent_at', 'link_id', 'message_text', 'message_sha256',
    'approved_by', 'approved_at', 'handed_by', 'handed_at', 'sent_xact', 'outcome_by', 'outcome_at', 'revision', 'updated_at'];
  allowed text[];
  ver estimate_version%rowtype;
  a agreement%rowtype;
  cp contact_point%rowtype;
  l signed_link%rowtype;
  v_contact uuid;
  v_name text;
  v_tz text;
  v_reason text;
begin
  if tg_op = 'DELETE' then
    raise exception 'a delivery is never deleted; its outcome is recorded' using errcode = 'insufficient_privilege';
  end if;

  if tg_op = 'INSERT' then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[])
       and not (is_active_member(new.company_id, array['estimator', 'project_manager']::member_role[]) and new.purpose in ('quote', 'agreement')) then
      raise exception 'only an active Owner/Admin queues a delivery; Sales and a Project manager hand over an approved quote or agreement' using errcode = 'insufficient_privilege';
    end if;
    if new.status is distinct from (case when new.purpose in ('reminder', 'invoice', 'receipt', 'payment_reminder', 'credit_memo', 'change_order', 'completion_certificate', 'warranty') then 'draft' else 'queued' end)::delivery_status then
      raise exception 'a reminder, a money document, a change order, a certificate or a warranty starts as a draft for review; every other delivery starts queued' using errcode = 'insufficient_privilege';
    end if;
    if exists (select 1 from jsonb_each(to_jsonb(new)) e
                where e.key = any (moving) and e.key not in ('status', 'revision', 'updated_at') and e.value <> 'null'::jsonb) then
      raise exception 'a delivery starts with no approval, handoff or outcome' using errcode = 'insufficient_privilege';
    end if;
    -- A money document names its stored document and is handed over in person only.
    if (new.purpose in ('invoice', 'receipt', 'payment_reminder', 'credit_memo')) <> (new.payment_document_id is not null) then
      raise exception 'a money delivery names its payment document, and no other delivery does' using errcode = 'check_violation';
    end if;
    -- A38a: a money document may also go by link (an SMS or email handed to Carson's phone or mailbox), as a quote does.
    -- A change order, a completion certificate and a warranty are handed over in person only (no link; link delivery waits).
    -- A38a: so may a change order, a completion certificate and a warranty.
    -- A certificate or a warranty names its stored closeout document, and no other delivery does.
    if (new.purpose in ('completion_certificate', 'warranty')) <> (new.closeout_document_id is not null) then
      raise exception 'a certificate or warranty delivery names its closeout document, and no other delivery does' using errcode = 'check_violation';
    end if;
    select * into ver from estimate_version v where v.company_id = new.company_id and v.id = new.version_id;
    if not found then
      raise exception 'a delivery binds a quote version in its own company' using errcode = 'foreign_key_violation';
    end if;
    perform lock_quote_chain(ver.project_id, ver.option_id);
    select * into ver from estimate_version v where v.company_id = new.company_id and v.id = new.version_id;
    if new.project_id is distinct from ver.project_id then
      raise exception 'a delivery names its version''s project' using errcode = 'check_violation';
    end if;
    if ver.state not in ('approved', 'issued', 'accepted')
       or (ver.state <> 'approved' and new.purpose = 'quote' and not is_active_member(new.company_id, array['owner_admin']::member_role[])) then
      raise exception 'version_closed: quote version % is %; only an approved, issued or accepted version is sent', ver.number, ver.state using errcode = 'RT409';
    end if;
    -- A change is never sent as a quote: migration 026's delivery_not_change_quote refuses it (change_not_a_quote); there is one refusal, not two.
    -- A change order is a version that amends an accepted root.
    if new.purpose = 'change_order' and ver.amends_id is null then
      raise exception 'version_closed: quote version % amends nothing; only a change version goes as a change order', ver.number using errcode = 'RT409';
    end if;
    -- F-A: once another version of the project is accepted, this one is never queued (an executed copy is the accepted
    -- version's own, so it is never refused here).
    if new.purpose <> 'executed_copy' and project_has_accepted_version(new.company_id, ver.project_id, ver.id) then
      raise exception 'version_accepted: another version of this project is accepted; changes go through a change order' using errcode = 'RT409';
    end if;
    if new.purpose <> 'quote' then
      select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
      if not found then
        raise exception 'a delivery binds an agreement in its own company' using errcode = 'foreign_key_violation';
      end if;
      if new.purpose not in ('change_order', 'completion_certificate', 'warranty') and a.version_id <> new.version_id then
        raise exception 'a delivery names its agreement''s quote version' using errcode = 'check_violation';
      end if;
      if new.purpose = 'executed_copy' then
        -- A manual delivery only: a simulated copy satisfies no gate (invariant 10; review F2).
        if new.capability_mode <> 'manual' then
          raise exception 'an executed copy is a manual delivery; a simulated one satisfies no gate (invariant 10)' using errcode = 'insufficient_privilege';
        end if;
        -- Queued in the executing transaction, or again for a signer whose copy was suppressed or failed (review F1); the
        -- unique index keeps one live copy per signer.
        if a.state <> 'executed'
           or (a.executed_xact is distinct from current_xact()
               and not exists (select 1 from delivery x where x.company_id = new.company_id and x.agreement_id = new.agreement_id
                                and x.project_contact_id = new.project_contact_id and x.purpose = 'executed_copy'
                                and x.status in ('suppressed', 'failed'))) then
          raise exception 'an executed copy is queued in the transaction that executes its agreement, or again once that signer''s copy is suppressed or failed (invariant 9)'
            using errcode = 'insufficient_privilege';
        end if;
      elsif new.purpose = 'cancellation_notice' then
        -- The stored notice alone, on an executed agreement, as a recorded (manual) handover: a simulated one is never made.
        if a.state <> 'executed' then
          raise exception 'agreement_closed: the agreement is %; a notice of cancellation goes alone only on an executed agreement', a.state using errcode = 'RT409';
        end if;
        if new.capability_mode <> 'manual' then
          raise exception 'a notice of cancellation is a recorded handover; it is never simulated' using errcode = 'insufficient_privilege';
        end if;
      elsif new.purpose in ('invoice', 'receipt', 'payment_reminder', 'credit_memo') then
        if a.state <> 'executed' then
          raise exception 'agreement_closed: the agreement is %; money documents go only on an executed agreement', a.state using errcode = 'RT409';
        end if;
      elsif new.purpose = 'change_order' then
        -- The change amends the agreement's own accepted version, and the agreement is executed.
        if a.version_id is distinct from ver.amends_id then
          raise exception 'a change order names the agreement of the version it amends' using errcode = 'check_violation';
        end if;
        if a.state <> 'executed' then
          raise exception 'agreement_closed: the agreement is %; a change order goes only on an executed agreement', a.state using errcode = 'RT409';
        end if;
      elsif new.purpose in ('completion_certificate', 'warranty') then
        if a.state <> 'executed' then
          raise exception 'agreement_closed: the agreement is %; a certificate or warranty goes only on an executed agreement', a.state using errcode = 'RT409';
        end if;
        if new.version_id is distinct from agreement_contract_version(new.company_id, a.id) then
          raise exception 'a certificate or warranty names the agreement''s contract version' using errcode = 'check_violation';
        end if;
        if not exists (select 1 from closeout_document cd where cd.company_id = new.company_id and cd.id = new.closeout_document_id
                          and cd.agreement_id = a.id and cd.contract_version_id = new.version_id and cd.kind = new.purpose::text) then
          raise exception 'a certificate or warranty carries the closeout document of its own agreement, version and kind' using errcode = 'check_violation';
        end if;
      elsif a.state <> 'approved' then
        raise exception 'agreement_closed: the agreement is %; it is no longer sent for signing', a.state using errcode = 'RT409';
      end if;
      if new.purpose not in ('invoice', 'receipt', 'payment_reminder', 'credit_memo', 'change_order', 'completion_certificate', 'warranty') and not exists (select 1 from agreement_signer s where s.company_id = new.company_id and s.agreement_id = new.agreement_id
                      and s.project_contact_id = new.project_contact_id) then
        raise exception 'an agreement goes to its signers' using errcode = 'check_violation';
      end if;
    end if;
    select pc.contact_id, ct.name into v_contact, v_name
      from project_contact pc join contact ct on ct.company_id = pc.company_id and ct.id = pc.contact_id
     where pc.company_id = new.company_id and pc.id = new.project_contact_id and pc.project_id = new.project_id
       and pc.role in ('owner', 'signer', (case when new.purpose in ('invoice', 'receipt', 'payment_reminder', 'credit_memo') then 'payer' else 'signer' end)::project_role);
    if not found then
      raise exception 'a delivery goes to an owner or signer contact on the project (a money document also to its payer)' using errcode = 'check_violation';
    end if;
    if new.channel = 'in_person' then
      new.recipient_snapshot := v_name;
    else
      select * into cp from contact_point p where p.company_id = new.company_id and p.id = new.contact_point_id and p.contact_id = v_contact;
      if not found then
        raise exception 'an SMS or email goes to one of the contact''s own phone numbers or addresses' using errcode = 'check_violation';
      end if;
      if (new.channel = 'sms_carson_phone') <> (cp.kind = 'phone') then
        raise exception 'an SMS goes to a phone number and an email to an email address' using errcode = 'check_violation';
      end if;
      new.recipient_snapshot := cp.normalized;
    end if;
    if new.files is null or new.files is distinct from delivery_bound_files(new.company_id, new.purpose, new.version_id, new.agreement_id, new.payment_document_id, new.closeout_document_id)
       or jsonb_array_length(new.files) <> (case when new.purpose in ('quote', 'cancellation_notice', 'invoice', 'receipt', 'payment_reminder', 'credit_memo', 'change_order', 'completion_certificate', 'warranty') then 1
                                                 when new.purpose = 'executed_copy' then 3 else 2 end) then
      raise exception 'a delivery carries exactly its bound documents' using errcode = 'insufficient_privilege';
    end if;
    select project_time_zone(new.company_id, new.project_id) into v_tz;
    if new.link_expires_on is not null and new.link_expires_on < (now() at time zone v_tz)::date then
      raise exception 'a link''s expiry day is today or later' using errcode = 'check_violation';
    end if;
    if new.status = 'queued' then
      new.approved_by := app_user_id();
      new.approved_at := now();
    end if;
    new.created_by := app_user_id();
    new.created_at := now();
    new.created_xact := current_xact();
    new.updated_at := now();
    new.revision := 1;
    return new;
  end if;

  -- UPDATE
  if (to_jsonb(new) - moving) is distinct from (to_jsonb(old) - moving) then
    raise exception 'a delivery''s recipient, files and binding never change' using errcode = 'insufficient_privilege';
  end if;
  if new.status = old.status then
    raise exception 'conflict: a delivery changes only by moving to another status' using errcode = 'RT409';
  end if;
  if not ((old.status = 'draft' and new.status = 'queued')
          or (old.status = 'queued' and new.status in ('handed', 'sent', 'suppressed'))
          or (old.status = 'handed' and new.status in ('sent', 'failed'))) then
    raise exception 'conflict: a % delivery cannot become %', old.status, new.status using errcode = 'RT409';
  end if;
  if not is_active_member(old.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin moves a delivery' using errcode = 'insufficient_privilege';
  end if;
  allowed := case new.status
    when 'queued' then array['status', 'approved_by', 'approved_at']
    when 'handed' then array['status', 'link_id', 'message_text', 'message_sha256', 'handed_by', 'handed_at']
    when 'sent' then array['status', 'sent_at', 'sent_xact', 'outcome_by', 'outcome_at']
    when 'failed' then array['status', 'failed_reason', 'outcome_by', 'outcome_at']
    else array['status', 'suppressed_reason', 'outcome_by', 'outcome_at'] end;
  if (to_jsonb(new) - allowed - array['revision', 'updated_at']) is distinct from (to_jsonb(old) - allowed - array['revision', 'updated_at']) then
    raise exception 'a move to % changes only its own fields', new.status using errcode = 'insufficient_privilege';
  end if;

  if new.status = 'queued' then
    -- F-A: a draft is not reviewed into the queue once another version of the project is accepted.
    select * into ver from estimate_version v where v.company_id = old.company_id and v.id = old.version_id;
    perform lock_quote_chain(ver.project_id, ver.option_id);
    if old.purpose <> 'executed_copy' and project_has_accepted_version(old.company_id, ver.project_id, old.version_id) then
      raise exception 'version_accepted: another version of this project is accepted; changes go through a change order' using errcode = 'RT409';
    end if;
    new.approved_by := app_user_id();
    new.approved_at := now();
  elsif new.status = 'handed' then
    if old.channel = 'in_person' or old.capability_mode <> 'manual' then
      raise exception 'only a manual SMS or email is handed to Carson''s phone or mailbox' using errcode = 'insufficient_privilege';
    end if;
    select * into ver from estimate_version v where v.company_id = old.company_id and v.id = old.version_id;
    perform lock_quote_chain(ver.project_id, ver.option_id);
    v_reason := delivery_recheck(new);
    if v_reason is not null then
      raise exception '%: the pre-send check failed (CG5), so this delivery is not handed off', v_reason using errcode = 'RT409';
    end if;
    -- F-A: not handed off once another version of the project is accepted; the row stays queued.
    if old.purpose <> 'executed_copy' and project_has_accepted_version(old.company_id, ver.project_id, old.version_id) then
      raise exception 'version_accepted: another version of this project is accepted; changes go through a change order' using errcode = 'RT409';
    end if;
    select project_time_zone(old.company_id, old.project_id) into v_tz;
    select * into l from signed_link s where s.company_id = old.company_id and s.id = new.link_id;
    if not found or l.created_xact <> current_xact() or l.revoked_at is not null or l.project_contact_id <> old.project_contact_id
       or l.files is distinct from old.files or l.version_id <> old.version_id or l.agreement_id is distinct from old.agreement_id
       or l.expires_at is distinct from local_midnight_after(old.link_expires_on, v_tz)
       or l.purpose <> (case when old.purpose in ('agreement', 'reminder') then 'review_and_sign' else 'documents' end)::link_purpose then
      raise exception 'a handoff carries a link made for it, in the same transaction, expiring at the end of the delivery''s day' using errcode = 'insufficient_privilege';
    end if;
    new.handed_by := app_user_id();
    new.handed_at := now();
  elsif new.status = 'sent' then
    if old.status = 'queued' then
      if not (old.capability_mode = 'simulated' or (old.channel = 'in_person' and old.capability_mode = 'manual')) then
        raise exception 'an SMS or email is sent only through a handoff that Carson confirms' using errcode = 'insufficient_privilege';
      end if;
      select * into ver from estimate_version v where v.company_id = old.company_id and v.id = old.version_id;
      perform lock_quote_chain(ver.project_id, ver.option_id);
      v_reason := delivery_recheck(new);
      if v_reason is not null then
        raise exception '%: the pre-send check failed (CG5), so this delivery is not sent', v_reason using errcode = 'RT409';
      end if;
      -- F-A: not sent in person (or simulated) once another version of the project is accepted. A handed SMS or email
      -- confirmed as sent below already left Carson's phone, so its outcome is recorded as it happened.
      if old.purpose <> 'executed_copy' and project_has_accepted_version(old.company_id, ver.project_id, old.version_id) then
        raise exception 'version_accepted: another version of this project is accepted; changes go through a change order' using errcode = 'RT409';
      end if;
      new.sent_at := now();
    elsif new.sent_at is null or new.sent_at < old.handed_at or new.sent_at > now() then
      raise exception 'a confirmed send happened between the handoff and now' using errcode = 'check_violation';
    end if;
    new.sent_xact := current_xact();
    new.outcome_by := app_user_id();
    new.outcome_at := now();
  else
    new.outcome_by := app_user_id();
    new.outcome_at := now();
  end if;
  return new;
end
$function$;

CREATE OR REPLACE FUNCTION public.canvass_event_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  latest text;
  locked boolean;
  knock_needs_licence boolean;
  me uuid;
begin
  if new.kind = 'assign' then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin assigns buildings' using errcode = 'insufficient_privilege';
    end if;
    if new.assigned_to is not null and not exists (
         select 1 from membership m where m.company_id = new.company_id and m.id = new.assigned_to
            and m.revoked_at is null and m.role in ('owner_admin', 'estimator', 'project_manager')) then
      raise exception 'buildings are assigned to an active Owner/Admin or Estimator' using errcode = 'check_violation';
    end if;
  elsif not is_active_member(new.company_id, array['owner_admin', 'estimator', 'project_manager']::member_role[]) then
    raise exception 'only an active Owner/Admin or Estimator records canvassing' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from building_index b where b.id = new.building_id and b.gone_at is null) then
    raise exception 'canvassing is recorded on a building in the index' using errcode = 'foreign_key_violation';
  end if;
  if new.kind = 'status' then
    -- One status change per building at a time, so Do not knock cannot be overtaken by a race.
    perform pg_advisory_xact_lock(hashtextextended('canvass:' || new.company_id::text || ':' || new.building_id::text, 0));
    select e.status into latest from canvass_event e
     where e.company_id = new.company_id and e.building_id = new.building_id and e.kind = 'status'
     order by e.seq desc limit 1;
    select r.locks_building into locked from canvass_result r where r.key = latest;
    if coalesce(locked, false) then
      raise exception 'do_not_knock_permanent: Do not knock is permanent for this building' using errcode = 'RT409';
    end if;
    if new.status = 'do_not_knock' and new.dnk_reason is null then
      raise exception 'dnk_reason_required: Do not knock needs a reason (sign posted, or asked not to return)' using errcode = 'check_violation';
    end if;
    select r.needs_licence into knock_needs_licence from canvass_result r where r.key = new.status;
    if coalesce(knock_needs_licence, false) then
      select m.id into me from membership m where m.company_id = new.company_id and m.user_id = app_user_id() and m.revoked_at is null;
      if not exists (
           select 1 from (select l.licence_number, l.expires_on from canvasser_licence l
                           where l.company_id = new.company_id and l.membership_id = me order by l.seq desc limit 1) cur
            where cur.licence_number is not null
              and (cur.expires_on is null
                   or cur.expires_on >= (now() at time zone area_time_zone(new.company_id, new.area_id))::date)) then
        raise exception 'peddler_licence_required: a door-knock outcome needs a City peddler licence on file (W6)' using errcode = 'RT409';
      end if;
    end if;
  end if;
  new.actor := app_user_id();
  new.at := now();
  return new;
end
$function$;


-- Review round 1 (2026-12-15): the readers that judge a quote or change-order valid_until, or a delivery's link_expires_on, read the job's zone too, so every
-- reader agrees with the guards above. Each is the definition as of migration 220 (read from a migrated database), with only the zone expression changed:
--   delivery_recheck    quote expiry (valid_until) and link_expires_on at handoff: the delivery's project's zone (it was the company's);
--   link_paper_current  a change-order link's valid_until: the link's project's zone;
--   agreement_guard     the 'expired' check on valid_until at insert only: the version's project's zone. time_zone_mismatch (CLK-1) is untouched.

CREATE OR REPLACE FUNCTION public.delivery_recheck(d delivery)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  ver estimate_version%rowtype;
  a agreement%rowtype;
  pd payment_document%rowtype;
  cp contact_point%rowtype;
  v_contact uuid;
  v_tz text;
begin
  select * into ver from estimate_version v where v.company_id = d.company_id and v.id = d.version_id;
  select project_time_zone(d.company_id, d.project_id) into v_tz;
  if ver.state not in ('approved', 'issued', 'accepted') then
    return 'approval_revoked';
  end if;
  -- The carve-out is only for v1's executed copy, invoices, receipts and reminders (and the T15 purposes); a quote, an
  -- agreement for signing and a quote reminder are superseded by any direct successor, as on A11 (migration 019).
  if (d.purpose in ('quote', 'agreement', 'reminder')
        and exists (select 1 from estimate_version s where s.company_id = ver.company_id and s.supersedes_id = ver.id))
     or (d.purpose not in ('quote', 'agreement', 'reminder') and version_is_superseded(d.company_id, ver.id)) then
    return 'superseded';
  end if;
  if ver.state <> 'accepted' and ver.valid_until is not null and (now() at time zone v_tz)::date > ver.valid_until then
    return 'expired';
  end if;
  if d.purpose <> 'quote' then
    select * into a from agreement x where x.company_id = d.company_id and x.id = d.agreement_id;
    if a.state = 'voided' then
      return 'agreement_voided';
    end if;
    if a.state = 'cancelled' then
      return 'agreement_cancelled';
    end if;
    if d.purpose in ('invoice', 'receipt', 'payment_reminder', 'credit_memo') then
      -- A money document goes only on an executed agreement; an invoice or reminder is moot once its installment is paid.
      -- A receipt is exempt: it is the proof of a payment.
      if a.state <> 'executed' then
        return 'approval_revoked';
      end if;
      if d.purpose not in ('receipt', 'credit_memo') then
        select * into pd from payment_document x where x.company_id = d.company_id and x.id = d.payment_document_id;
        if installment_paid_cents(d.company_id, pd.schedule_id, pd.installment_kind)
             + installment_credit_cents(d.company_id, pd.schedule_id, pd.installment_kind)
             >= (select i.amount_cents from installment i where i.company_id = d.company_id and i.schedule_id = pd.schedule_id and i.kind = pd.installment_kind) then
          return 'already_paid';
        end if;
      end if;
    elsif d.purpose in ('change_order', 'completion_certificate', 'warranty') then
      -- A change order, a certificate or a warranty goes only on an executed agreement; a change order also only on a version that amends one.
      if a.state <> 'executed' or (d.purpose = 'change_order' and ver.amends_id is null) then
        return 'approval_revoked';
      end if;
    elsif d.purpose in ('executed_copy', 'cancellation_notice') and a.state <> 'executed' then
      return 'approval_revoked';
    elsif d.purpose not in ('executed_copy', 'cancellation_notice') and a.state <> 'approved' then
      return case when a.state = 'executed' then 'already_executed' else 'approval_revoked' end;
    end if;
  end if;
  -- A link is made at the handoff and expires at the midnight ending its day: a day already past gives no link (F8).
  if d.link_expires_on is not null and d.link_expires_on < (now() at time zone v_tz)::date then
    return 'link_expired';
  end if;
  if not exists (select 1 from membership m where m.company_id = d.company_id and m.user_id = d.approved_by and m.revoked_at is null and m.role = 'owner_admin') then
    return 'approver_not_active';
  end if;
  -- A certificate or warranty queued on one contract version is not handed over once a change moved the contract (round 2).
  if d.purpose in ('completion_certificate', 'warranty') and agreement_contract_version(d.company_id, d.agreement_id) is distinct from d.version_id then
    return 'document_changed';
  end if;
  if d.files is distinct from delivery_bound_files(d.company_id, d.purpose, d.version_id, d.agreement_id, d.payment_document_id, d.closeout_document_id) then
    return 'document_changed';
  end if;
  select pc.contact_id into v_contact from project_contact pc
   where pc.company_id = d.company_id and pc.id = d.project_contact_id and pc.project_id = d.project_id
     and pc.role in ('owner', 'signer', (case when d.purpose in ('invoice', 'receipt', 'payment_reminder', 'credit_memo') then 'payer' else 'signer' end)::project_role);
  if not found or (d.purpose <> 'quote' and d.purpose not in ('invoice', 'receipt', 'payment_reminder', 'credit_memo', 'change_order', 'completion_certificate', 'warranty') and not exists (select 1 from agreement_signer s where s.company_id = d.company_id
                                                          and s.agreement_id = d.agreement_id and s.project_contact_id = d.project_contact_id)) then
    return 'not_on_project';
  end if;
  if d.channel <> 'in_person' then
    select * into cp from contact_point p where p.company_id = d.company_id and p.id = d.contact_point_id and p.contact_id = v_contact;
    if not found or cp.normalized is distinct from d.recipient_snapshot then
      return 'recipient_changed';
    end if;
  end if;
  if exists (select 1 from encounter_outcome e where e.company_id = d.company_id and e.project_id = d.project_id and e.kind = 'opt_out') then
    return 'opted_out';
  end if;
  if d.channel <> 'in_person' then
    if (d.channel = 'sms_carson_phone' and not cp.consent_text) or (d.channel = 'email_carson_mailbox' and not cp.consent_email) then
      return 'no_channel_consent';
    end if;
    if not exists (select 1 from evidence e
                    where e.company_id = d.company_id and e.kind = 'e_records_consent' and e.capability_mode in ('manual', 'live')
                      and e.subject_table = 'project_contact'
                      and e.subject_id in (select pc.id::text from project_contact pc
                                            where pc.company_id = d.company_id and pc.project_id = d.project_id and pc.contact_id = v_contact)
                      and (e.detail ->> 'channel') = case d.channel when 'sms_carson_phone' then 'sms' else 'email' end) then
      return 'no_erecords_consent';
    end if;
  end if;
  return null;
end
$function$;

CREATE OR REPLACE FUNCTION public.link_paper_current(p_link uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  l signed_link%rowtype;
  v estimate_version%rowtype;
  a agreement%rowtype;
  cd closeout_document%rowtype;
  pd payment_document%rowtype;
  v_kind text;
  v_sha text;
  v_tz text;
  v_found boolean;
begin
  select * into l from signed_link s where s.id = p_link;
  if not found or jsonb_array_length(l.files) <> 1 then
    return false;
  end if;
  v_kind := l.files -> 0 ->> 'kind';
  v_sha := l.files -> 0 ->> 'sha256';
  select * into a from agreement x where x.company_id = l.company_id and x.id = l.agreement_id;
  if not found or a.state = 'voided' then
    return false;
  end if;
  if v_kind = 'change_order' then
    select * into v from estimate_version x where x.company_id = l.company_id and x.id = l.version_id;
    v_found := found;
    select project_time_zone(l.company_id, l.project_id) into v_tz;
    return v_found and v.state in ('approved', 'issued', 'accepted') and not version_is_superseded(v.company_id, v.id)
       and (v.state = 'accepted' or v.valid_until is null or (now() at time zone v_tz)::date <= v.valid_until);
  elsif v_kind in ('completion_certificate', 'warranty') then
    select * into cd from closeout_document x where x.company_id = l.company_id and x.agreement_id = l.agreement_id and x.kind = v_kind and x.sha256 = v_sha;
    return found
       and not exists (select 1 from closeout_document n where n.company_id = cd.company_id and n.supersedes_id = cd.id)
       and agreement_contract_version(cd.company_id, cd.agreement_id) is not distinct from cd.contract_version_id
       and (v_kind = 'warranty' or certificate_current(cd.company_id, cd.project_id, cd.canonical_json));
  elsif v_kind in ('invoice', 'receipt', 'credit_memo') then
    select * into pd from payment_document x where x.company_id = l.company_id and x.agreement_id = l.agreement_id and x.kind::text = v_kind and x.sha256 = v_sha;
    if not found then
      return false;
    end if;
    if v_kind = 'invoice' then
      return not exists (select 1 from payment_document m where m.company_id = pd.company_id and m.corrects_document_id = pd.id and m.kind = 'credit_memo')
         and not exists (select 1 from payment_schedule s where s.company_id = pd.company_id and s.supersedes_id = pd.schedule_id)
         -- settled: the hand-over's already_paid rule (T14): payments net of reversals and refunds, plus credits, cover the installment.
         and not coalesce(installment_paid_cents(pd.company_id, pd.schedule_id, pd.installment_kind) + installment_credit_cents(pd.company_id, pd.schedule_id, pd.installment_kind)
                            >= (select i.amount_cents from installment i where i.company_id = pd.company_id and i.schedule_id = pd.schedule_id and i.kind = pd.installment_kind), false);
    elsif v_kind = 'receipt' then
      return not exists (select 1 from payment_event e where e.company_id = pd.company_id and e.relates_to_id = pd.payment_event_id and e.kind = 'reversal');
    end if;
    return true;
  end if;
  return true;
end
$function$;

CREATE OR REPLACE FUNCTION public.agreement_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  lifecycle constant text[] := array['state', 'oral_notice_at', 'oral_notice_by', 'oral_notice_recorded_by', 'oral_notice_recorded_at',
    'executed_at', 'executed_by', 'executed_xact', 'execution_key', 'acceptance_evidence_id', 'hold_released_at', 'hold_release_kind',
    'hold_override_reason', 'hold_released_by', 'work_commenced_at', 'cancellation_sent_at', 'cancellation_received_at',
    'cancellation_method', 'cancellation_postmark_unreadable', 'cancellation_note', 'cancellation_file_id', 'refund_due_by', 'cancelled_by',
    'cancelled_at', 'cancelled_xact', 'void_reason', 'voided_by', 'voided_at', 'revision', 'updated_at'];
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
                                           where e.key = any (lifecycle) and e.key not in ('state', 'revision', 'updated_at', 'cancellation_postmark_unreadable')
                                             and e.value <> 'null'::jsonb)
       or new.cancellation_postmark_unreadable then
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
    if ver.state <> 'accepted' and ver.valid_until is not null and (now() at time zone project_time_zone(ver.company_id, ver.project_id))::date > ver.valid_until then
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
    when 'cancel' then array['state', 'cancellation_sent_at', 'cancellation_received_at', 'cancellation_method', 'cancellation_postmark_unreadable', 'cancellation_note',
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
    if (new.cancellation_sent_at is null and not new.cancellation_postmark_unreadable) or new.cancellation_received_at is null or new.cancellation_method is null then
      raise exception 'a cancellation states when it was sent and received, and how' using errcode = 'check_violation';
    end if;
    if new.cancellation_sent_at > now() or new.cancellation_received_at > now() then
      raise exception 'a cancellation''s stated times cannot be in the future' using errcode = 'check_violation';
    end if;
    if new.cancellation_sent_at is not null and new.cancellation_received_at < new.cancellation_sent_at then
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
$function$;
