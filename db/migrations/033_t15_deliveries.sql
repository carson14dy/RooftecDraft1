-- T15 deliveries of change orders, completion certificates and warranties; the superseded carve-out; evidence kinds.
-- A change order, a certificate and a warranty start as drafts for Owner/Admin review and are handed over in person only
-- (link delivery waits). A change order does not supersede the contract it changes (version_is_superseded), so v1's
-- executed copy, invoices, receipts and reminders survive an accepted change; a plain successor still supersedes.
-- Edited in place, A12a round 1 (2026-11-29): the carve-out in delivery_recheck no longer applies to a quote, an agreement or a quote reminder.
-- Round 1 also: a certificate or warranty binds only the newest document of its kind, so a queued delivery whose document was replaced
-- is suppressed as document_changed at the send-time recheck.
-- Round 2: the send-time check also refuses (document_changed) a certificate or warranty whose contract version is no longer the
-- agreement's, and a certificate that prints a completion day that was since corrected.
-- Request SQL may not write readiness, work order, change order, closeout, material or crew evidence kinds.

-- ---------- delivery: the closeout document a certificate or warranty delivery carries ----------
alter table delivery add column closeout_document_id uuid;
alter table delivery add constraint delivery_closeout_document_fk foreign key (company_id, closeout_document_id) references closeout_document (company_id, id);
alter table delivery add constraint delivery_closeout_document check ((purpose in ('completion_certificate', 'warranty')) = (closeout_document_id is not null));
alter table delivery add constraint delivery_t15_in_person check (purpose not in ('change_order', 'completion_certificate', 'warranty') or channel = 'in_person');
-- No update grant names closeout_document_id: it is set at insert only.

-- ---------- the files a delivery carries ----------
-- The 4- and 5-argument functions are carried forward unchanged. A change order binds its change-order document, a
-- certificate or warranty binds its stored closeout document. A change version is never delivered as a quote: that refusal is
-- 026's delivery_not_change_quote (change_not_a_quote), not repeated here.
create function delivery_bound_files(p_company uuid, p_purpose delivery_purpose, p_version uuid, p_agreement uuid, p_payment_document uuid, p_closeout_document uuid) returns jsonb
  language sql stable set search_path = public, pg_temp
  as $$
    select case p_purpose
      when 'change_order' then
        (select jsonb_build_array(jsonb_build_object('kind', 'change_order', 'sha256', d.sha256))
           from estimate_document d join estimate_version v on v.company_id = d.company_id and v.id = d.version_id
          where d.company_id = p_company and d.version_id = p_version and d.kind = 'change_order' and v.amends_id is not null)
      when 'completion_certificate' then
        (select jsonb_build_array(jsonb_build_object('kind', cd.kind, 'sha256', cd.sha256))
           from closeout_document cd
          where cd.company_id = p_company and cd.id = p_closeout_document and cd.agreement_id = p_agreement
            and cd.kind = p_purpose::text and cd.contract_version_id = p_version
            and certificate_current(cd.company_id, cd.project_id, cd.canonical_json)
            and not exists (select 1 from closeout_document n where n.company_id = cd.company_id and n.supersedes_id = cd.id))
      when 'warranty' then
        (select jsonb_build_array(jsonb_build_object('kind', cd.kind, 'sha256', cd.sha256))
           from closeout_document cd
          where cd.company_id = p_company and cd.id = p_closeout_document and cd.agreement_id = p_agreement
            and cd.kind = p_purpose::text and cd.contract_version_id = p_version
            and not exists (select 1 from closeout_document n where n.company_id = cd.company_id and n.supersedes_id = cd.id))
      else delivery_bound_files(p_company, p_purpose, p_version, p_agreement, p_payment_document)
    end
  $$;
revoke all on function delivery_bound_files(uuid, delivery_purpose, uuid, uuid, uuid, uuid) from public;
grant execute on function delivery_bound_files(uuid, delivery_purpose, uuid, uuid, uuid, uuid) to rooftec_app;

-- ---------- the pre-send check (CG5), carried forward whole ----------
-- The order is the domain's deliveryRecheck: version checks (a change order does not supersede its root), agreement_voided,
-- agreement_cancelled, then the purpose checks, then the rest. A change order, certificate or warranty goes to an owner or
-- signer contact on the project; no agreement signer row is needed.
create or replace function delivery_recheck(d delivery) returns text
  language plpgsql stable set search_path = public, pg_temp
  as $$
declare
  ver estimate_version%rowtype;
  a agreement%rowtype;
  pd payment_document%rowtype;
  cp contact_point%rowtype;
  v_contact uuid;
  v_tz text;
begin
  select * into ver from estimate_version v where v.company_id = d.company_id and v.id = d.version_id;
  select c.time_zone into v_tz from company c where c.id = d.company_id;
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
    if d.purpose in ('invoice', 'receipt', 'payment_reminder') then
      -- A money document goes only on an executed agreement; an invoice or reminder is moot once its installment is paid.
      -- A receipt is exempt: it is the proof of a payment.
      if a.state <> 'executed' then
        return 'approval_revoked';
      end if;
      if d.purpose <> 'receipt' then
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
    elsif d.purpose = 'executed_copy' and a.state <> 'executed' then
      return 'approval_revoked';
    elsif d.purpose <> 'executed_copy' and a.state <> 'approved' then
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
     and pc.role in ('owner', 'signer', (case when d.purpose in ('invoice', 'receipt', 'payment_reminder') then 'payer' else 'signer' end)::project_role);
  if not found or (d.purpose <> 'quote' and d.purpose not in ('invoice', 'receipt', 'payment_reminder', 'change_order', 'completion_certificate', 'warranty') and not exists (select 1 from agreement_signer s where s.company_id = d.company_id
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
$$;

-- ---------- the delivery guard, carried forward whole: a change order, certificate and warranty start as drafts ----------
create or replace function delivery_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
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
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin queues a delivery' using errcode = 'insufficient_privilege';
    end if;
    if new.status is distinct from (case when new.purpose in ('reminder', 'invoice', 'receipt', 'payment_reminder', 'change_order', 'completion_certificate', 'warranty') then 'draft' else 'queued' end)::delivery_status then
      raise exception 'a reminder, a money document, a change order, a certificate or a warranty starts as a draft for review; every other delivery starts queued' using errcode = 'insufficient_privilege';
    end if;
    if exists (select 1 from jsonb_each(to_jsonb(new)) e
                where e.key = any (moving) and e.key not in ('status', 'revision', 'updated_at') and e.value <> 'null'::jsonb) then
      raise exception 'a delivery starts with no approval, handoff or outcome' using errcode = 'insufficient_privilege';
    end if;
    -- A money document names its stored document and is handed over in person only.
    if (new.purpose in ('invoice', 'receipt', 'payment_reminder')) <> (new.payment_document_id is not null) then
      raise exception 'a money delivery names its payment document, and no other delivery does' using errcode = 'check_violation';
    end if;
    if new.purpose in ('invoice', 'receipt', 'payment_reminder') and new.channel <> 'in_person' then
      raise exception 'a money document is handed over in person only' using errcode = 'check_violation';
    end if;
    -- A change order, a completion certificate and a warranty are handed over in person only (no link; link delivery waits).
    if new.purpose in ('change_order', 'completion_certificate', 'warranty') and new.channel <> 'in_person' then
      raise exception 'a change order, a completion certificate and a warranty are handed over in person only' using errcode = 'check_violation';
    end if;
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
    if ver.state not in ('approved', 'issued', 'accepted') then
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
      elsif new.purpose in ('invoice', 'receipt', 'payment_reminder') then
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
      if new.purpose not in ('invoice', 'receipt', 'payment_reminder', 'change_order', 'completion_certificate', 'warranty') and not exists (select 1 from agreement_signer s where s.company_id = new.company_id and s.agreement_id = new.agreement_id
                      and s.project_contact_id = new.project_contact_id) then
        raise exception 'an agreement goes to its signers' using errcode = 'check_violation';
      end if;
    end if;
    select pc.contact_id, ct.name into v_contact, v_name
      from project_contact pc join contact ct on ct.company_id = pc.company_id and ct.id = pc.contact_id
     where pc.company_id = new.company_id and pc.id = new.project_contact_id and pc.project_id = new.project_id
       and pc.role in ('owner', 'signer', (case when new.purpose in ('invoice', 'receipt', 'payment_reminder') then 'payer' else 'signer' end)::project_role);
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
       or jsonb_array_length(new.files) <> (case when new.purpose in ('quote', 'invoice', 'receipt', 'payment_reminder', 'change_order', 'completion_certificate', 'warranty') then 1
                                                 when new.purpose = 'executed_copy' then 3 else 2 end) then
      raise exception 'a delivery carries exactly its bound documents' using errcode = 'insufficient_privilege';
    end if;
    select c.time_zone into v_tz from company c where c.id = new.company_id;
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
    select c.time_zone into v_tz from company c where c.id = old.company_id;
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
$$;


-- ---------- evidence: T15 kinds are refused in user sessions, carried forward whole ----------
create or replace function evidence_guard() returns trigger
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
    -- Money is recorded in the payment ledger and its documents, never as evidence.
    if new.kind ~ '^(payment|invoice|receipt)' then
      raise exception 'money is recorded in the payment ledger, not as evidence' using errcode = 'insufficient_privilege';
    end if;
    -- Readiness, work orders, change orders, closeout, materials and crew have tables of their own.
    if new.kind ~ '^(readiness|work_order|change_order|closeout|completion|warranty|material|crew)' then
      raise exception 'readiness, work orders, change orders, closeout, materials and crew are recorded in their own tables, not as evidence' using errcode = 'insufficient_privilege';
    end if;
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

revoke all on function delivery_bound_files(uuid, delivery_purpose, uuid, uuid) from public;
revoke all on function delivery_recheck(delivery) from public;
revoke all on function delivery_guard() from public;
revoke all on function evidence_guard() from public;
