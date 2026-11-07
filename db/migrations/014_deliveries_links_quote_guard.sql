-- 014: deliveries at $0, signed customer links, and the quote versions' issued and declined states (T13, P04; S4, CG5,
-- N18-1, N18-7, invariants 2, 4, 9 and 10).
--
-- Rules this file sets up (T13 plan section 4 and its F12 addendum):
--   * nothing is sent by the app. A delivery is one recipient's record and outcome: an SMS or email is composed by the
--     server and handed to Carson's own phone or mailbox (queued -> handed), and Carson confirms it sent or failed;
--     paper goes in person (queued -> sent); a simulated delivery is labelled, carries no link and satisfies no gate.
--     A reminder starts as a draft for Owner/Admin review. A handed row is never handed again.
--   * a delivery carries exactly its bound documents (never what the request names), and before an SMS or email is
--     handed the pre-send check (CG5) runs again under the quote-chain locks: the version and agreement still open, the
--     approver still an active Owner/Admin, the files unchanged, the recipient unchanged, channel consent, no opt-out,
--     and manual e-records consent (N18-7). A failed check refuses the handoff; the server suppresses it with the reason.
--   * a signed link is a 256-bit token the server hands out once; only its SHA-256 is stored. It is made only for a
--     handoff, expires at the local midnight ending its delivery's expiry day, and is revoked once with a reason.
--     resolve_signed_link() maps a hash to its company, its id and whether it is live, expired or revoked, nothing more.
--     A delivery whose expiry day passed before its handoff is suppressed (link_expired), never handed.
--   * the executed copy is a manual delivery queued for every signer in the executing transaction; once a signer's copy
--     is suppressed or failed, Owner/Admin may queue that signer another (one live copy per signer; review F1).
--   * a version is issued only by a confirmed manual delivery of its quote or of its agreement, in the transaction that
--     confirms it; declined is the customer's no. Sending is never acceptance.
--   * last: every row-level-security table except evidence, agreement_signature and audit_event refuses any write from
--     a link session (refuse_link_writes), and every function in public pins its search path (F12 escape-6).

-- ---------- enums ----------
create type delivery_purpose as enum ('quote', 'agreement', 'executed_copy', 'reminder');
create type delivery_channel as enum ('sms_carson_phone', 'email_carson_mailbox', 'in_person');
create type delivery_status as enum ('draft', 'queued', 'handed', 'sent', 'failed', 'suppressed');
create type link_purpose as enum ('documents', 'review_and_sign');

-- ---------- signed_link ----------
create table signed_link (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  version_id uuid not null,
  agreement_id uuid,
  project_contact_id uuid not null,                            -- the audience
  purpose link_purpose not null,
  files jsonb not null check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) between 1 and 3),
  token_sha256 text not null check (token_sha256 ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by text references auth_user ("id"),
  revoke_reason text,
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  constraint signed_link_token_unique unique (token_sha256),       -- across the installation
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, version_id) references estimate_version (company_id, id),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  foreign key (company_id, project_contact_id) references project_contact (company_id, id),
  constraint revoke_fields check (
    (revoked_at is null) = (revoked_by is null) and (revoked_at is null) = (revoke_reason is null)
    and (revoke_reason is null or length(trim(revoke_reason)) between 1 and 500)),
  constraint review_needs_agreement check (purpose <> 'review_and_sign' or agreement_id is not null)
);
create index signed_link_project_idx on signed_link (company_id, project_id);

-- ---------- delivery: the DeliveryRecord and the manual outbox, one row per recipient ----------
create table delivery (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  version_id uuid not null,
  agreement_id uuid,
  purpose delivery_purpose not null,
  channel delivery_channel not null,
  capability_mode capability_mode not null check (capability_mode in ('simulated', 'manual')),  -- no app-sent (live) channel exists
  project_contact_id uuid not null,
  contact_point_id uuid,
  recipient_snapshot text not null check (length(trim(recipient_snapshot)) between 1 and 320),
  files jsonb not null check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) between 1 and 3),
  link_expires_on date,
  link_id uuid,
  message_text text check (message_text is null or length(message_text) between 1 and 400),
  message_sha256 text check (message_sha256 is null or message_sha256 ~ '^[0-9a-f]{64}$'),
  status delivery_status not null,
  suppressed_reason text check (suppressed_reason is null or suppressed_reason in ('approval_revoked', 'approver_not_active', 'superseded',
    'expired', 'document_changed', 'agreement_voided', 'agreement_cancelled', 'already_executed', 'not_on_project', 'recipient_changed',
    'opted_out', 'no_channel_consent', 'no_erecords_consent', 'link_expired')),
  failed_reason text check (failed_reason is null or length(trim(failed_reason)) between 1 and 500),
  idempotency_key text not null check (length(idempotency_key) between 8 and 220),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  approved_by text references auth_user ("id"),
  approved_at timestamptz,
  handed_by text references auth_user ("id"),
  handed_at timestamptz,
  sent_at timestamptz,
  sent_xact bigint,
  outcome_by text references auth_user ("id"),
  outcome_at timestamptz,
  revision integer not null default 1,
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, version_id) references estimate_version (company_id, id),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  foreign key (company_id, project_contact_id) references project_contact (company_id, id),
  foreign key (company_id, contact_point_id) references contact_point (company_id, id),
  foreign key (company_id, link_id) references signed_link (company_id, id),
  constraint channel_point check ((channel = 'in_person') = (contact_point_id is null)),
  constraint purpose_agreement check ((purpose = 'quote') = (agreement_id is null)),
  constraint message_hash check (message_text is null or message_sha256 = encode(sha256(convert_to(message_text, 'UTF8')), 'hex')),
  constraint approval_fields check (
    (approved_by is null) = (approved_at is null) and (status = 'draft') = (approved_by is null)),
  constraint handed_fields check (
    (handed_by is null) = (handed_at is null)
    and (handed_at is null) = (link_id is null) and (handed_at is null) = (message_text is null)
    and (status not in ('handed', 'failed') or handed_at is not null)
    and (status in ('handed', 'sent', 'failed') or handed_at is null)),
  constraint outcome_fields check (
    (status = 'suppressed') = (suppressed_reason is not null)
    and (status = 'failed') = (failed_reason is not null)
    and (status = 'sent') = (sent_at is not null and sent_xact is not null)
    and (status = 'sent' or (sent_at is null and sent_xact is null))
    and (status in ('sent', 'failed', 'suppressed')) = (outcome_by is not null and outcome_at is not null)
    and (status in ('sent', 'failed', 'suppressed') or (outcome_by is null and outcome_at is null)))
);
-- One live executed copy per signer: a suppressed or failed copy leaves room for another (review F1).
create unique index delivery_one_executed_copy on delivery (company_id, agreement_id, project_contact_id)
  where purpose = 'executed_copy' and status in ('queued', 'handed', 'sent');
create index delivery_project_idx on delivery (company_id, project_id);
create index delivery_agreement_idx on delivery (company_id, agreement_id);

-- The files a delivery must carry, from the stored documents only: the quote's for a quote; the contract and notice
-- for an agreement or a reminder; and the execution record too for an executed copy (the domain's boundFiles()).
create function delivery_bound_files(p_company uuid, p_purpose delivery_purpose, p_version uuid, p_agreement uuid) returns jsonb
  language sql stable set search_path = public, pg_temp
  as $$
    select case when p_purpose = 'quote' then
      (select jsonb_build_array(jsonb_build_object('kind', 'customer_quote', 'sha256', v.document_sha256))
         from estimate_version v where v.company_id = p_company and v.id = p_version and v.document_sha256 is not null)
    else
      (select jsonb_agg(jsonb_build_object('kind', d.kind, 'sha256', d.sha256) order by case d.kind when 'contract' then 1 when 'notice' then 2 else 3 end)
         from agreement_document d where d.company_id = p_company and d.agreement_id = p_agreement
          and (d.kind in ('contract', 'notice') or p_purpose = 'executed_copy'))
    end
  $$;

-- The pre-send check (CG5), in the domain's order (packages/domain/src/delivery.ts deliveryRecheck): null when the
-- delivery may go, else the first reason it may not.
create function delivery_recheck(d delivery) returns text
  language plpgsql stable set search_path = public, pg_temp
  as $$
declare
  ver estimate_version%rowtype;
  a agreement%rowtype;
  cp contact_point%rowtype;
  v_contact uuid;
  v_tz text;
begin
  select * into ver from estimate_version v where v.company_id = d.company_id and v.id = d.version_id;
  select c.time_zone into v_tz from company c where c.id = d.company_id;
  if ver.state not in ('approved', 'issued', 'accepted') then
    return 'approval_revoked';
  end if;
  if exists (select 1 from estimate_version s where s.company_id = ver.company_id and s.supersedes_id = ver.id) then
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
    if d.purpose = 'executed_copy' and a.state <> 'executed' then
      return 'approval_revoked';
    end if;
    if d.purpose <> 'executed_copy' and a.state <> 'approved' then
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
  if d.files is distinct from delivery_bound_files(d.company_id, d.purpose, d.version_id, d.agreement_id) then
    return 'document_changed';
  end if;
  select pc.contact_id into v_contact from project_contact pc
   where pc.company_id = d.company_id and pc.id = d.project_contact_id and pc.project_id = d.project_id and pc.role in ('owner', 'signer');
  if not found or (d.purpose <> 'quote' and not exists (select 1 from agreement_signer s where s.company_id = d.company_id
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

create function delivery_guard() returns trigger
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
    if new.status is distinct from (case when new.purpose = 'reminder' then 'draft' else 'queued' end)::delivery_status then
      raise exception 'a reminder starts as a draft for review; every other delivery starts queued' using errcode = 'insufficient_privilege';
    end if;
    if exists (select 1 from jsonb_each(to_jsonb(new)) e
                where e.key = any (moving) and e.key not in ('status', 'revision', 'updated_at') and e.value <> 'null'::jsonb) then
      raise exception 'a delivery starts with no approval, handoff or outcome' using errcode = 'insufficient_privilege';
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
    -- F-A: once another version of the project is accepted, this one is never queued (an executed copy is the accepted
    -- version's own, so it is never refused here).
    if new.purpose <> 'executed_copy' and project_has_accepted_version(new.company_id, ver.project_id, ver.id) then
      raise exception 'version_accepted: another version of this project is accepted; changes go through a change order (T15)' using errcode = 'RT409';
    end if;
    if new.purpose <> 'quote' then
      select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
      if not found then
        raise exception 'a delivery binds an agreement in its own company' using errcode = 'foreign_key_violation';
      end if;
      if a.version_id <> new.version_id then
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
      elsif a.state <> 'approved' then
        raise exception 'agreement_closed: the agreement is %; it is no longer sent for signing', a.state using errcode = 'RT409';
      end if;
      if not exists (select 1 from agreement_signer s where s.company_id = new.company_id and s.agreement_id = new.agreement_id
                      and s.project_contact_id = new.project_contact_id) then
        raise exception 'an agreement goes to its signers' using errcode = 'check_violation';
      end if;
    end if;
    select pc.contact_id, ct.name into v_contact, v_name
      from project_contact pc join contact ct on ct.company_id = pc.company_id and ct.id = pc.contact_id
     where pc.company_id = new.company_id and pc.id = new.project_contact_id and pc.project_id = new.project_id and pc.role in ('owner', 'signer');
    if not found then
      raise exception 'a delivery goes to an owner or signer contact on the project' using errcode = 'check_violation';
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
    if new.files is distinct from delivery_bound_files(new.company_id, new.purpose, new.version_id, new.agreement_id)
       or jsonb_array_length(new.files) <> (case new.purpose when 'quote' then 1 when 'executed_copy' then 3 else 2 end) then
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
      raise exception 'version_accepted: another version of this project is accepted; changes go through a change order (T15)' using errcode = 'RT409';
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
      raise exception 'version_accepted: another version of this project is accepted; changes go through a change order (T15)' using errcode = 'RT409';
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
        raise exception 'version_accepted: another version of this project is accepted; changes go through a change order (T15)' using errcode = 'RT409';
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
create trigger delivery_guard before insert or update or delete on delivery for each row execute function delivery_guard();
create trigger delivery_revision before update on delivery for each row execute function bump_revision();
create trigger delivery_no_truncate before truncate on delivery for each statement execute function append_only();
create trigger delivery_audit after insert or update on delivery for each row execute function audit_row();

create function signed_link_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  ver estimate_version%rowtype;
  a agreement%rowtype;
begin
  if tg_op = 'DELETE' then
    raise exception 'a link is never deleted; revoke it' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - array['revoke_reason', 'revoked_at', 'revoked_by']) is distinct from (to_jsonb(old) - array['revoke_reason', 'revoked_at', 'revoked_by']) then
      raise exception 'a link changes only by being revoked' using errcode = 'insufficient_privilege';
    end if;
    if old.revoked_at is not null then
      raise exception 'already_revoked: this link is already revoked' using errcode = 'RT409';
    end if;
    if not is_active_member(old.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin revokes a link' using errcode = 'insufficient_privilege';
    end if;
    new.revoked_at := now();
    new.revoked_by := app_user_id();
    return new;
  end if;
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin makes a link, at a handoff' using errcode = 'insufficient_privilege';
  end if;
  if new.revoked_at is not null or new.revoked_by is not null or new.revoke_reason is not null then
    raise exception 'a link starts unrevoked' using errcode = 'insufficient_privilege';
  end if;
  if new.expires_at <= now() then
    raise exception 'a link expires later than now' using errcode = 'check_violation';
  end if;
  select * into ver from estimate_version v where v.company_id = new.company_id and v.id = new.version_id;
  if not found then
    raise exception 'a link binds a quote version in its own company' using errcode = 'foreign_key_violation';
  end if;
  if new.project_id is distinct from ver.project_id then
    raise exception 'a link names its version''s project' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from project_contact pc where pc.company_id = new.company_id and pc.id = new.project_contact_id
                  and pc.project_id = new.project_id and pc.role in ('owner', 'signer')) then
    raise exception 'a link''s audience is an owner or signer contact on the project' using errcode = 'check_violation';
  end if;
  if new.agreement_id is not null then
    select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
    if not found or a.version_id <> new.version_id then
      raise exception 'a link names its agreement''s quote version' using errcode = 'check_violation';
    end if;
  end if;
  if new.purpose = 'review_and_sign' then
    if a.state <> 'approved' then
      raise exception 'agreement_closed: the agreement is %; it is no longer sent for signing', a.state using errcode = 'RT409';
    end if;
    if not exists (select 1 from agreement_signer s where s.company_id = new.company_id and s.agreement_id = new.agreement_id
                    and s.project_contact_id = new.project_contact_id) then
      raise exception 'a review-and-sign link''s audience signs the agreement' using errcode = 'check_violation';
    end if;
    if not (new.files @> jsonb_build_array(jsonb_build_object('kind', 'contract', 'sha256', a.contract_sha256))) then
      raise exception 'a review-and-sign link carries the agreement''s contract' using errcode = 'check_violation';
    end if;
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
-- At commit: a link exists only for a delivery's handoff.
create function signed_link_commit_check() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not exists (select 1 from delivery d where d.company_id = new.company_id and d.link_id = new.id) then
    raise exception 'a link is made only for a delivery''s handoff' using errcode = 'insufficient_privilege';
  end if;
  return null;
end
$$;
create trigger signed_link_guard before insert or update or delete on signed_link for each row execute function signed_link_guard();
create trigger signed_link_no_truncate before truncate on signed_link for each statement execute function append_only();
create trigger signed_link_audit after insert or update on signed_link for each row execute function audit_row_except('token_sha256');
create constraint trigger signed_link_commit_check after insert on signed_link deferrable initially deferred
  for each row execute function signed_link_commit_check();

-- A link token's SHA-256 to its company, its id and its state (revoked wins over expired), and nothing else: no
-- audience, files, purpose or project. Only a live link gets a signed context; the route reads the rest under RLS.
create function resolve_signed_link(p_token_sha256 text)
  returns table (company_id uuid, link_id uuid, link_state text)
  language sql stable security definer set search_path = public, pg_temp
  as $$ select s.company_id, s.id,
               case when s.revoked_at is not null then 'revoked' when s.expires_at <= now() then 'expired' else 'live' end
          from signed_link s
         where p_token_sha256 ~ '^[0-9a-f]{64}$' and s.token_sha256 = p_token_sha256 $$;
revoke all on function resolve_signed_link(text) from public;
grant execute on function resolve_signed_link(text) to rooftec_app;

-- The simulated page's signatures name their link (013 could not: signed_link did not exist yet).
alter table agreement_signature add constraint agreement_signature_link
  foreign key (company_id, link_id) references signed_link (company_id, id);
-- One simulated signing-page row per link: a revisit or a loop of fresh keys returns the first (review F23).
create unique index agreement_signature_one_per_link on agreement_signature (company_id, link_id) where method = 'signing_page';
-- One simulated e-records consent per link (the link's own consent; evidence_guard stamps its link_id), and one manual
-- consent per idempotency key (review F36).
create unique index evidence_one_link_consent on evidence (company_id, (detail ->> 'link_id'))
  where kind = 'e_records_consent' and capability_mode = 'simulated';
create unique index evidence_consent_key on evidence (company_id, (detail ->> 'idempotencyKey'))
  where kind = 'e_records_consent' and capability_mode = 'manual' and detail ? 'idempotencyKey';

-- ---------- quote versions: issued and declined ----------
alter table estimate_version
  add column issued_by text references auth_user ("id"),
  add column issued_at timestamptz,
  add column issued_delivery_id uuid;
alter table estimate_version add constraint estimate_version_issued_delivery
  foreign key (company_id, issued_delivery_id) references delivery (company_id, id);
alter table estimate_version drop constraint approval_by_state;
alter table estimate_version add constraint approval_by_state check (
  (state not in ('approved', 'issued', 'accepted', 'declined') or approved_at is not null) and (state not in ('draft', 'returned') or approved_at is null));
alter table estimate_version drop constraint closed_fields;
alter table estimate_version add constraint closed_fields check (
  (state in ('returned', 'voided', 'declined')) = (closed_by is not null and closed_at is not null and length(trim(coalesce(state_reason, ''))) between 1 and 500)
  and (state in ('returned', 'voided', 'declined') or (closed_by is null and closed_at is null and state_reason is null)));
alter table estimate_version add constraint issued_fields check (
  (issued_by is null) = (issued_at is null) and (issued_by is null) = (issued_delivery_id is null)
  and (issued_by is null or state in ('issued', 'accepted', 'declined', 'voided')));

-- The moves a version makes: packages/domain/src/quote.ts VERSION_TRANSITIONS holds the same table, and the schema
-- test compares the two.
create or replace function estimate_version_transitions() returns table (from_state quote_version_state, to_state quote_version_state)
  language sql immutable set search_path = public, pg_temp
  as $$
    values ('draft'::quote_version_state, 'approved'::quote_version_state),
           ('draft', 'returned'),
           ('draft', 'voided'),
           ('approved', 'issued'),
           ('approved', 'accepted'),
           ('approved', 'declined'),
           ('approved', 'voided'),
           ('issued', 'accepted'),
           ('issued', 'declined'),
           ('issued', 'voided')
  $$;

-- 009's immutability guard, carried forward whole, with issued and declined (T13).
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
    if project_has_accepted_version(new.company_id, new.project_id, null) then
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
      raise exception '%: another version of this project is accepted; changes go through a change order (T15)',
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
grant update (issued_delivery_id) on estimate_version to rooftec_app;

-- ---------- row-level security: one tenant policy each, the company read once per statement ----------
do $$
declare t text;
begin
  foreach t in array array['signed_link', 'delivery'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
  end loop;
end
$$;

-- ---------- what the runtime role may do ----------
grant select, insert on signed_link, delivery to rooftec_app;
grant update (revoke_reason) on signed_link to rooftec_app;
grant update (status, suppressed_reason, failed_reason, sent_at, link_id, message_text, message_sha256) on delivery to rooftec_app;
grant execute on function delivery_bound_files(uuid, delivery_purpose, uuid, uuid), delivery_recheck(delivery) to rooftec_app;

-- ---------- a customer link writes only its consent and signature rows (the write half of F-D) ----------
-- A link session runs as rooftec_app with company-wide row-level security. Every table it could write refuses it,
-- except the three whose own guards check a link's rows (evidence_guard, agreement_signature_guard, audit_event_actor).
-- A future table must attach this trigger too (tests/integration/table-guard.test.ts).
-- Known limit (review F20): large objects are outside every table, and PostgreSQL lets any role create one, so a link
-- session (or any request session) can write one, owned by rooftec_app and so readable by every company's request SQL
-- until the next start. No route uses large objects; at each start the owner takes over every large object owned by
-- rooftec_app or a login (server/db-logins.ts prepareLogins, F12 escape-5). Closing it per role needs a superuser change
-- to pg_catalog's lo_* functions, which the restore drill would then have to carry; that is left as an open item.
create function refuse_link_writes() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if app_link_id() is not null then
    raise exception 'a customer link writes only its consent and signature rows (T13)' using errcode = 'insufficient_privilege';
  end if;
  return null;
end
$$;
do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
              and c.relname not in ('evidence', 'agreement_signature', 'audit_event')
            order by 1
  loop
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t.relname);
  end loop;
end
$$;

-- ---------- last: every function in public searches public, then pg_temp (F12 escape-6) ----------
-- A session's temporary schema is otherwise searched first, so a function that names a table could read the
-- session's own copy. Extension members (PostGIS) are left alone.
do $$
declare p record;
begin
  for p in select f.oid::regprocedure as fn
             from pg_proc f join pg_namespace n on n.oid = f.pronamespace join pg_language l on l.oid = f.prolang
            where n.nspname = 'public' and l.lanname in ('plpgsql', 'sql')
              and not exists (select from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = f.oid and d.deptype = 'e')
              and (f.proconfig is null or not ('search_path=public, pg_temp' = any (f.proconfig)))
  loop
    execute format('alter function %s set search_path = public, pg_temp', p.fn);
  end loop;
end
$$;
