-- 110: two A33a rules the first agreement migration (013) could not hold (A33a; docs/changes/2026-12-10-A33a.md).
--   * agreement.cancellation_postmark_unreadable: the fact that a mailed cancellation's postmark could not be read (1.4e, question 57: it is
--     honored as on time). It was words at the start of the note; it is its own column now. It is false on every agreement that is not a
--     cancelled one with the method 'mail', and it is set only by the cancel move, as the other cancellation columns are (agreement_guard).
--     No agreement row is rewritten: an agreement cancelled before this migration reads false, as it was recorded.
--   * agreement_return_file_guard: besides an active Owner/Admin, an active Sales member (stored role 'estimator') may attach a signed copy
--     ('signature' purpose) to an approved agreement of a job he sold (project.sold_by, 042). Reads stay with the Owner or an Admin (the
--     server's agreement.manage), and every other purpose and state stays as 013 wrote it.
alter table agreement add column cancellation_postmark_unreadable boolean not null default false;
alter table agreement add constraint postmark_fields check (
  not cancellation_postmark_unreadable or (state = 'cancelled' and cancellation_method = 'mail'));
grant update (cancellation_postmark_unreadable) on agreement to rooftec_app;
-- A cancelled agreement's sent time is null exactly when its postmark was unreadable and the customer gave no sent time: unknown is not a
-- date, so the received time is never copied into it. 013's cancelled_fields required a sent time on every cancelled agreement; it is
-- the same rule here with that one exception.
alter table agreement drop constraint cancelled_fields;
alter table agreement add constraint cancelled_fields check (
  (state = 'cancelled') = (cancelled_by is not null and cancelled_at is not null and cancelled_xact is not null
                           and cancellation_received_at is not null and cancellation_method is not null
                           and (cancellation_sent_at is not null or cancellation_postmark_unreadable))
  and (state = 'cancelled' or (cancelled_by is null and cancelled_at is null and cancelled_xact is null and cancellation_sent_at is null
                               and cancellation_received_at is null and cancellation_method is null and cancellation_note is null
                               and cancellation_file_id is null and refund_due_by is null)));

-- The agreement's guard as 013 wrote it, with the new column in the lifecycle list and in the cancel move's own fields, and an insert
-- that cannot start with the postmark flag set.
create or replace function agreement_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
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
$$;

create or replace function agreement_return_file_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v_state agreement_state;
  v_sales boolean := false;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    -- A Sales member signs nothing and executes nothing: he attaches a signed copy for the Owner, on a job he sold, while the agreement is approved.
    v_sales := new.purpose = 'signature'
      and is_active_member(new.company_id, array['estimator']::member_role[])
      and exists (select 1 from agreement a join project p on p.company_id = a.company_id and p.id = a.project_id
                   where a.company_id = new.company_id and a.id = new.agreement_id and a.state = 'approved' and p.sold_by = app_user_id());
    if not v_sales then
      raise exception 'only an active Owner/Admin, or Sales on a job he sold, records a returned file' using errcode = 'insufficient_privilege';
    end if;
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
