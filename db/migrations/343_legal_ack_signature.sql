-- 343 (legal 1, part 3): two more legal stops warn, they do not wait. Carson, 2026-12-16: "For legal things I want an acknowledge button but
-- nevers stops you. Only warns with acknowledge."
--   agreement_signature_guard (013, with 310's sample-purge delete patch exactly as it stands): a manual or live signature with no sent delivery to
--     that signer before the stated signing time passes when a warning_ack row exists for this agreement (subject_table 'agreement'), key
--     legal.signature.not_delivered and this signer (warning_values.projectContactId). Every other check is unchanged: a signer of this agreement, the
--     contract and notice hashes, an open agreement and version, a returned file, the time range, one counting signature per signer (the unique index),
--     and a simulated signature counts for nothing. The route writes the acknowledgement in the same transaction.
--   The canvass peddler-licence pass is in migration 370, after gates 3's 364 (which redefines canvass_event_guard).

CREATE OR REPLACE FUNCTION public.agreement_signature_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  a agreement%rowtype;
  ver estimate_version%rowtype;
  ctx record;
  l record;
  v_state agreement_state;
begin
  if tg_op = 'DELETE' and coalesce(current_setting('rooftec_sample.purge', true), '') = 'on' and current_user <> 'rooftec_app' then
    return old;
  end if;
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
                      and d.sent_at <= new.signed_at_stated)
       -- 343 (legal 1, part 3): the press is the record. An acknowledgment of legal.signature.not_delivered for this agreement and this signer lets it through.
       and not exists (select 1 from warning_ack k
                        where k.company_id = new.company_id and k.subject_table = 'agreement' and k.subject_id = new.agreement_id::text
                          and k.warning_key = 'legal.signature.not_delivered' and k.warning_values ->> 'projectContactId' = new.project_contact_id::text) then
      raise exception 'not_delivered: the agreement was not delivered to this signer (confirmed as sent) before the stated signing time'
        using errcode = 'RT409';
    end if;
    new.recorded_by := app_user_id();
  end if;
  new.recorded_at := now();
  new.created_xact := current_xact();
  return new;
end
$function$;
