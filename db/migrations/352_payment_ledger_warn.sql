-- 352 (gates2 payments): the schedule and the ledger's rules become warnings the person acknowledges (Carson, 2026-12-16: "For legal things I want an
-- acknowledge button but nevers stops you. Only warns with acknowledge"; "Nothing for the owner should be blocked"; docs/spec/acknowledge.md).
-- The route records the press (warning_ack, migration 341) in the same transaction before its write; the guard lets the write through when the press
-- is on record for that agreement and key (warning_acknowledged(), migration 360, read when the guard runs). Every other refusal stays as it was.
--   * payment.schedule_not_executed   an installment schedule on an agreement that is not executed          (payment_schedule_guard)
--   * payment.deposit_over_cap        a schedule's deposit, or a payment on the deposit, past the MNY-7 cap     (commit check, payment_event_guard)
--   * payment.schedule_replaces_invoiced  a new schedule for the same contract after an invoice exists       (payment_schedule_invoiced_guard)
--   * payment.record_not_executed     a payment recorded on an agreement that is not executed                (inbound_event_guard, payment_event_guard)
-- A schedule that went over the cap on a press is stored with cap_check 'over_cap_acknowledged', so it never reads "passed".
-- Each function's text is read from the database and only the named refusals change; the check fails loudly if a text is not found exactly once.

create function pg_temp.patch_once(p_function regprocedure, p_from text, p_to text, p_label text) returns void
  language plpgsql as $$
declare
  def text := pg_get_functiondef(p_function);
begin
  if (length(def) - length(replace(def, p_from, ''))) / length(p_from) <> 1 then
    raise exception '352: % is not in % exactly once', p_label, p_function::text;
  end if;
  execute replace(def, p_from, p_to);
end
$$;

alter table payment_schedule drop constraint payment_schedule_cap_check_check;
alter table payment_schedule add constraint payment_schedule_cap_check_check
  check (cap_check in ('passed', 'no_cap', 'not_checked_mny7_unset', 'over_cap_acknowledged'));

select pg_temp.patch_once('payment_schedule_guard()'::regprocedure,
  $q$  if a.state <> 'executed' then
    raise exception 'not_executed: only an executed agreement takes an installment schedule'$q$,
  $q$  if a.state <> 'executed' and not warning_acknowledged('agreement', a.id::text, 'payment.schedule_not_executed') then
    raise exception 'not_executed: only an executed agreement takes an installment schedule'$q$,
  'the not-executed refusal');

select pg_temp.patch_once('payment_schedule_commit_check()'::regprocedure,
  $q$(new.deposit_rule ->> 'maxCents')::bigint) then$q$,
  $q$(new.deposit_rule ->> 'maxCents')::bigint)
       and not warning_acknowledged('agreement', new.agreement_id::text, 'payment.deposit_over_cap') then$q$,
  'the deposit cap refusal');

select pg_temp.patch_once('payment_schedule_invoiced_guard()'::regprocedure,
  $q$    ) then
      raise exception 'schedule_invoiced:$q$,
  $q$    ) and not warning_acknowledged('agreement', new.agreement_id::text, 'payment.schedule_replaces_invoiced') then
      raise exception 'schedule_invoiced:$q$,
  'the invoiced-schedule refusal');

select pg_temp.patch_once('inbound_event_guard()'::regprocedure,
  $q$  if not (a.state = 'executed' or (a.state = 'cancelled' and v_kind in ('refund', 'reversal'))) then$q$,
  $q$  if not (a.state = 'executed' or (a.state = 'cancelled' and v_kind in ('refund', 'reversal')))
     and not warning_acknowledged('agreement', a.id::text, 'payment.record_not_executed') then$q$,
  'the not-executed refusal');

select pg_temp.patch_once('payment_event_guard()'::regprocedure,
  $q$  if not (a.state = 'executed' or (a.state = 'cancelled' and (new.kind in ('refund', 'reversal') or ib.received_while_executed))) then$q$,
  $q$  if not (a.state = 'executed' or (a.state = 'cancelled' and (new.kind in ('refund', 'reversal') or ib.received_while_executed)))
     and not warning_acknowledged('agreement', a.id::text, 'payment.record_not_executed') then$q$,
  'the not-executed refusal');

select pg_temp.patch_once('payment_event_guard()'::regprocedure,
  $q$      if installment_paid_cents(new.company_id, s.id, 'deposit') + new.amount_cents > v_cap then$q$,
  $q$      if installment_paid_cents(new.company_id, s.id, 'deposit') + new.amount_cents > v_cap
         and not warning_acknowledged('agreement', a.id::text, 'payment.deposit_over_cap') then$q$,
  'the deposit cap refusal');

drop function pg_temp.patch_once(regprocedure, text, text, text);
