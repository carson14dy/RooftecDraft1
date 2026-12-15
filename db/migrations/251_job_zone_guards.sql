-- 251: three guards read the zone where a row belongs to a job or an area (A60e).
--
-- estimate_version_guard (the approval day and the acceptance day) and delivery_guard (a link's expiry day at insert, and the day its
-- link expires at handoff) read the project's zone: its area's, else the company's (the order A60c's job zone uses, server/projects.ts).
-- canvass_event_guard (a peddler licence's expiry day) reads the zone of the area the event is tagged with (migration 181), else the
-- company's. A project or event with no area, and a company with a single area on its own zone, read exactly what they read before.
--
-- Kept on the company zone, by decision: commission_rate_guard, completion_record_guard, pilot_record_guard, agreement_guard,
-- deadline_clock_guard, work_day_guard, material_day_guard; CLK-1 and time_zone_mismatch are untouched.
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
