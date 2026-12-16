-- 340: warn, don't block (legal 1). A job whose paperwork rule set is unknown can be prepared, executed and moved on.
--
-- The agreement freezes the rule set it was prepared under ('SD', or 'unknown' when the job's rule set is unknown), written at insert and never
-- changed (agreement_guard already refuses any change to a column that is not a lifecycle one). An agreement frozen unknown writes the same three
-- clock rows: sd_signing UNKNOWN with a fixed reason (no 72-hour state window is invented), ftc KNOWN from the federal pack (CLK-4, CLK-5), and hold
-- UNKNOWN with a fixed reason. The Owner override on an unknown agreement waits for the federal window only. South Dakota agreements are unchanged.
-- Definitions are the latest ones (agreement_guard: 251; deadline_clock_guard: 013), each with only what this change needs altered.

alter table agreement add column rule_set text not null default 'SD' check (rule_set in ('SD', 'unknown'));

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
  if tg_op = 'DELETE' and coalesce(current_setting('rooftec_sample.purge', true), '') = 'on' and current_user <> 'rooftec_app' then
    return old;
  end if;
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
    -- 340: an agreement on a job pinned to the South Dakota rules is never frozen unknown.
    if new.rule_set = 'unknown' and exists (select 1 from project p where p.company_id = new.company_id and p.id = ver.project_id and p.rule_set_key = 'SD') then
      raise exception 'an agreement on a job pinned to the South Dakota rules is frozen South Dakota, never unknown' using errcode = 'check_violation';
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
      if old.rule_set = 'unknown' then
        -- 340: no state window exists on an agreement frozen unknown; the override waits for the federal window (CLK-4, CLK-5) only.
        if v_ftc is null or v_ftc > now() then
          raise exception 'windows_open: an override waits until the federal cancellation window has ended' using errcode = 'RT409';
        end if;
      elsif v_sd is null or v_ftc is null or v_sd > now() or v_ftc > now() then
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

-- deadline_clock_guard: a consistency backstop for every clock row; the walk itself stays in the domain.
create or replace function deadline_clock_guard() returns trigger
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
  if new.kind = 'sd_signing' and a.rule_set = 'unknown' then
    -- 340: an agreement frozen unknown has no state window: the row is unknown with the fixed reason, never a known time.
    if new.due_at is not null or new.due_local_day is not null
       or new.unknown_reason is distinct from 'the state cancellation window is not set (state rules unknown)' then
      raise exception 'the state window of an agreement frozen unknown is not set (state rules unknown)' using errcode = 'check_violation';
    end if;
  elsif new.kind = 'sd_signing' then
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
    if a.rule_set = 'unknown' then
      if new.due_at is not null or new.unknown_reason is distinct from 'the state cancellation window is not set, so the release time is unknown' then
        raise exception 'the hold of an agreement frozen unknown is unknown: the state cancellation window is not set' using errcode = 'check_violation';
      end if;
    elsif v_sd is null or v_ftc is null then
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
