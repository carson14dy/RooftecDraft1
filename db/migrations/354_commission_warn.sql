-- 354 (gates2 payments): three commission rules become warnings the person acknowledges (Carson, 2026-12-16: "For legal things I want an acknowledge
-- button but nevers stops you. Only warns with acknowledge"; "Nothing for the owner should be blocked"; docs/spec/acknowledge.md).
-- The route records the press (warning_ack, migration 341) in the same transaction before its write; the guard lets the write through when the press
-- is on record (warning_acknowledged(), migration 360):
--   * commission.approve_unknown_amount   approve a line whose amount is unknown. The amount stays unknown (null, never 0).   (subject: the line)
--   * commission.pay_out_unapproved       pay out a line that was never approved. approved_by and approved_at stay empty.     (subject: the line)
--   * commission.rates_start_day          a new pair of rates that starts on or before today, or before the pair before it.   (subject: the company)
-- state_shape follows: an approved line may have no amount, and a paid-out line may have no approval. Paying out an unknown amount stays impossible
-- (there is nothing to pay), and so does moving a line backwards or twice.
-- The function text is read from the database and only the named refusals change; the check fails loudly if a text is not found exactly once.

create function pg_temp.patch_once(p_function regprocedure, p_from text, p_to text, p_label text) returns void
  language plpgsql as $$
declare
  def text := pg_get_functiondef(p_function);
begin
  if (length(def) - length(replace(def, p_from, ''))) / length(p_from) <> 1 then
    raise exception '354: % is not in % exactly once', p_label, p_function::text;
  end if;
  execute replace(def, p_from, p_to);
end
$$;

alter table commission_line drop constraint state_shape;
alter table commission_line add constraint state_shape check (
  (state = 'earned' and approved_by is null and approved_at is null and paid_out_by is null and paid_out_at is null)
  or (state = 'approved' and approved_by is not null and approved_at is not null and paid_out_by is null and paid_out_at is null)
  or (state = 'paid_out' and amount_cents is not null and (approved_by is null) = (approved_at is null) and paid_out_by is not null and paid_out_at is not null));

select pg_temp.patch_once('commission_rate_guard()'::regprocedure,
  $q$  if new.start_day <= v_today or (v_latest is not null and new.start_day <= v_latest) then$q$,
  $q$  if (new.start_day <= v_today or (v_latest is not null and new.start_day <= v_latest))
     and not warning_acknowledged('company', new.company_id::text, 'commission.rates_start_day') then$q$,
  'the start-day refusal');

select pg_temp.patch_once('commission_line_guard()'::regprocedure,
  $q$    if old.amount_cents is null then$q$,
  $q$    if old.amount_cents is null and not warning_acknowledged('commission_line', old.id::text, 'commission.approve_unknown_amount') then$q$,
  'the unknown-amount refusal');

select pg_temp.patch_once('commission_line_guard()'::regprocedure,
  $q$  elsif old.state = 'approved' and new.state = 'paid_out' then
    new.paid_out_by := app_user_id();
    new.paid_out_at := now();$q$,
  $q$  elsif old.state = 'approved' and new.state = 'paid_out' then
    new.paid_out_by := app_user_id();
    new.paid_out_at := now();
  elsif old.state = 'earned' and new.state = 'paid_out' and warning_acknowledged('commission_line', old.id::text, 'commission.pay_out_unapproved') then
    new.paid_out_by := app_user_id();
    new.paid_out_at := now();$q$,
  'the earned-to-paid-out refusal');

drop function pg_temp.patch_once(regprocedure, text, text, text);
