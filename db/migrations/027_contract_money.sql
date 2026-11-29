-- T15 contract money (CG10, C.4, FX10). D2 is signed 2026-11-16 (the CPA and counsel review the billing and final-payment wording).
--   * One money rule when the contract total changes: an accepted change moves the contract; when a schedule exists, the
--     same transaction writes schedule n+1 with deposit and progress unchanged and final = old final + change. It is
--     refused when the final installment is invoiced, when any credit memo exists on the agreement, when the new final is
--     not positive, or when it is below what is already paid on the final (checked in that order; the domain twin is
--     rescheduleForChange in packages/domain/src/change-order.ts). With no schedule yet, the first schedule binds to the
--     new contract.
--   * Invoices are unique per agreement (an installment is invoiced once, on whichever schedule was current) and credit
--     memos are counted per agreement. An invoice is never edited or re-issued; a supplier cost never touches payment rows.
--   * A schedule is bound to the agreement's contract version (agreement_contract_version) and its total.
-- Money is integer cents in bigint. Errors: RT409 for a conflict with current state, 42501 for what is never allowed.
-- Locks, as the T14 guards take them: lock_quote_chain(project, option), then the 'pay:' advisory lock of the agreement.

-- ---------- one invoice per installment per agreement ----------
drop index payment_document_one_invoice;
create unique index payment_document_one_invoice_per_agreement on payment_document (company_id, agreement_id, installment_kind) where kind = 'invoice';

-- ---------- credits are counted per agreement (every schedule of p_schedule's agreement) ----------
create or replace function schedule_credit_cents(p_company uuid, p_schedule uuid) returns bigint
  language sql stable set search_path = public, pg_temp
  as $$
    select coalesce(sum(m.amount_cents), 0)::bigint
      from payment_schedule s
      join payment_document i on i.company_id = s.company_id and i.agreement_id = s.agreement_id and i.kind = 'invoice'
      join payment_document m on m.company_id = i.company_id and m.corrects_document_id = i.id and m.kind = 'credit_memo'
     where s.company_id = p_company and s.id = p_schedule
  $$;
revoke all on function schedule_credit_cents(uuid, uuid) from public;
grant execute on function schedule_credit_cents(uuid, uuid) to rooftec_app;

create or replace function installment_credit_cents(p_company uuid, p_schedule uuid, p_kind installment_kind) returns bigint
  language sql stable set search_path = public, pg_temp
  as $$
    select coalesce(sum(m.amount_cents), 0)::bigint
      from payment_schedule s
      join payment_document i on i.company_id = s.company_id and i.agreement_id = s.agreement_id and i.kind = 'invoice'
      join payment_document m on m.company_id = i.company_id and m.corrects_document_id = i.id and m.kind = 'credit_memo'
     where s.company_id = p_company and s.id = p_schedule and i.installment_kind = p_kind
  $$;
revoke all on function installment_credit_cents(uuid, uuid, installment_kind) from public;
grant execute on function installment_credit_cents(uuid, uuid, installment_kind) to rooftec_app;

-- ---------- payment_schedule_guard: 016's guard carried forward whole; the schedule binds to the contract version ----------
create or replace function payment_schedule_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  v_total bigint;
  v_cur_number integer;
  v_cur_id uuid;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin enters an installment schedule' using errcode = 'insufficient_privilege';
  end if;
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a schedule belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  perform lock_quote_chain(a.project_id, a.option_id);
  perform pg_advisory_xact_lock(hashtextextended('pay:' || a.id::text, 0));
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if a.state <> 'executed' then
    raise exception 'not_executed: only an executed agreement takes an installment schedule' using errcode = 'RT409';
  end if;
  if new.project_id <> a.project_id or new.version_id is distinct from agreement_contract_version(new.company_id, a.id) then
    raise exception 'a schedule is for its agreement''s project and contract version' using errcode = 'check_violation';
  end if;
  v_total := contract_total_cents(new.company_id, a.id);
  if new.contract_cents is distinct from v_total then
    raise exception 'the schedule''s contract is its contract version''s total' using errcode = 'insufficient_privilege';
  end if;
  select s.schedule_number, s.id into v_cur_number, v_cur_id
    from payment_schedule s where s.company_id = new.company_id and s.agreement_id = new.agreement_id
   order by s.schedule_number desc limit 1;
  if not found then
    if new.schedule_number <> 1 or new.supersedes_id is not null then
      raise exception 'schedule_moved: the agreement''s first schedule is number 1' using errcode = 'RT409';
    end if;
  elsif new.schedule_number <> v_cur_number + 1 or new.supersedes_id is distinct from v_cur_id then
    raise exception 'schedule_moved: the agreement''s current schedule is now number %', v_cur_number using errcode = 'RT409';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function payment_schedule_guard() from public;
-- ---------- payment_document_guard: 018's guard carried forward whole; an installment is invoiced once per agreement ----------
-- The credit functions above now cover the agreement. The internal_figure, constant-ID and "simulated" backstops stay.
create or replace function payment_document_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  s payment_schedule%rowtype;
  s_inv payment_schedule%rowtype;
  d jsonb;
  i installment%rowtype;
  e payment_event%rowtype;
  inv payment_document%rowtype;
  v_collected bigint;
  v_cum bigint;
  v_due bigint;
  v_credits bigint;
  v_cr bigint;
  v_over bigint;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin renders a payment document' using errcode = 'insufficient_privilege';
  end if;
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a payment document belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if new.project_id <> a.project_id then
    raise exception 'a payment document is for its agreement''s project' using errcode = 'check_violation';
  end if;
  perform lock_quote_chain(a.project_id, a.option_id);
  perform pg_advisory_xact_lock(hashtextextended('pay:' || a.id::text, 0));
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if new.kind = 'invoice' and a.state <> 'executed' then
    raise exception 'not_executed: an invoice is written on an executed agreement' using errcode = 'RT409';
  elsif a.state not in ('executed', 'cancelled') then
    raise exception 'not_executed: this document is written on an executed or cancelled agreement' using errcode = 'RT409';
  end if;
  select * into s from payment_schedule x where x.company_id = new.company_id and x.agreement_id = new.agreement_id
   order by x.schedule_number desc limit 1;
  if not found then
    raise exception 'no_schedule: enter the installment schedule first' using errcode = 'RT409';
  end if;
  -- A credit memo corrects an invoice and keeps that invoice's schedule, which a change order may have superseded since.
  if new.schedule_id <> s.id and new.kind = 'credit_memo' then
    select * into s_inv from payment_schedule x
     where x.company_id = new.company_id and x.agreement_id = new.agreement_id and x.id = new.schedule_id
       and x.id = (select m.schedule_id from payment_document m where m.company_id = new.company_id and m.id = new.corrects_document_id and m.kind = 'invoice');
    if found then
      s := s_inv;
    end if;
  end if;
  if new.schedule_id <> s.id then
    raise exception 'a payment document is for the agreement''s current schedule' using errcode = 'check_violation';
  end if;
  if new.contract_cents is distinct from s.contract_cents then
    raise exception 'the stored contract is the one the database computes' using errcode = 'insufficient_privilege';
  end if;
  if new.kind = 'invoice' and exists (select 1 from payment_document x where x.company_id = new.company_id and x.agreement_id = a.id
                                         and x.kind = 'invoice' and x.installment_kind = new.installment_kind) then
    raise exception 'already_invoiced: this installment already has an invoice on the agreement (any schedule)' using errcode = 'RT409';
  end if;
  if new.number is not null then
    raise exception 'document numbers wait for NUM-1''s format; number stays empty with its reason' using errcode = 'insufficient_privilege';
  end if;
  begin
    d := new.document_json::jsonb;
  exception when others then
    raise exception 'the stored document is not JSON' using errcode = 'check_violation';
  end;
  if jsonb_typeof(d) <> 'object' or d ->> 'schema' is distinct from new.schema or d -> 'number' is distinct from 'null'::jsonb then
    raise exception 'the stored schema and number are the ones the database computes' using errcode = 'insufficient_privilege';
  end if;
  -- Nothing internal prints on a customer document (R8, C.2): no cost or margin key, no reference or mode, no simulated
  -- marker and no constant ID. The domain builders never write them; this is the backstop. The word "simulated" is refused
  -- anywhere in the text, owner-entered fields included: it fails closed, and the message says so.
  if new.document_json ~ ('"(labor|unitPrice|extended|materials|directCost|overhead|margin|floor|impliedMargin|impliedMarginNetOfExcise'
                          '|excise|overheadOverride|overheadPct|marginPct|laborOverrides|steepAddOns|floorCheck|priceEventIds'
                          '|reference|capabilityMode|capability_mode|mode)"[[:space:]]*:')
     or new.document_json ~* 'simulated'
     or new.document_json ~ '(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-[0-9]' then
    raise exception 'internal_figure: a customer document carries no cost, margin, reference, mode, constant ID or the word "simulated" anywhere (owner text included)'
      using errcode = 'insufficient_privilege';
  end if;

  if new.kind = 'invoice' then
    select * into i from installment x where x.company_id = new.company_id and x.schedule_id = s.id and x.kind = new.installment_kind;
    if not found then
      raise exception 'the schedule has no such installment' using errcode = 'check_violation';
    end if;
    v_collected := money_collected(new.company_id, a.id);
    select coalesce(sum(x.amount_cents), 0) into v_cum from installment x
     where x.company_id = new.company_id and x.schedule_id = s.id and x.kind <= new.installment_kind;
    v_cr := schedule_credit_cents(new.company_id, s.id);
    v_due := v_cum - v_cr - v_collected;
    if v_due <= 0 then
      raise exception 'nothing_due: nothing is due on this installment' using errcode = 'RT409';
    end if;
    if new.paid_to_date_cents is distinct from v_collected then
      raise exception 'the stored paid to date is the one the database computes' using errcode = 'insufficient_privilege';
    end if;
    if new.due_now_cents is distinct from v_due then
      raise exception 'the stored amount due is the one the database computes' using errcode = 'insufficient_privilege';
    end if;
    if d #>> '{amounts,contract,$n}' is distinct from new.contract_cents::text
       or d #>> '{amounts,paidToDate,$n}' is distinct from new.paid_to_date_cents::text
       or d #>> '{amounts,dueNow,$n}' is distinct from new.due_now_cents::text then
      raise exception 'the stored document''s amounts are the ones the database computes' using errcode = 'insufficient_privilege';
    end if;
    if v_cr > 0 then
      if d #>> '{amounts,credits,$n}' is distinct from v_cr::text then
        raise exception 'the stored document''s credits are the ones the database computes' using errcode = 'insufficient_privilege';
      end if;
    elsif d #> '{amounts,credits}' is not null then
      raise exception 'the stored document''s credits are the ones the database computes' using errcode = 'insufficient_privilege';
    end if;
    if d ->> 'installment' is distinct from new.installment_kind::text
       or d ->> 'dueUpon' is distinct from i.due_upon
       or d ->> 'lienWaiver' is distinct from i.lien_waiver_point then
      raise exception 'the stored document''s installment, due point and lien waiver point are the ones the schedule holds' using errcode = 'insufficient_privilege';
    end if;

  elsif new.kind = 'receipt' then
    select * into e from payment_event x where x.company_id = new.company_id and x.id = new.payment_event_id and x.agreement_id = a.id;
    if not found then
      raise exception 'a receipt is for a payment on its own agreement' using errcode = 'foreign_key_violation';
    end if;
    if e.kind <> 'settled' or e.capability_mode <> 'manual' then
      raise exception 'a receipt is for a manual settled payment' using errcode = 'insufficient_privilege';
    end if;
    if new.amount_cents is distinct from e.amount_cents then
      raise exception 'the stored amount is the one the database computes' using errcode = 'insufficient_privilege';
    end if;
    if new.installment_kind is distinct from payment_event_installment(new.company_id, e.id) then
      raise exception 'the stored installment is the one the database computes' using errcode = 'insufficient_privilege';
    end if;
    v_collected := money_collected(new.company_id, a.id);
    v_cr := schedule_credit_cents(new.company_id, s.id);
    if new.paid_to_date_cents is distinct from v_collected then
      raise exception 'the stored paid to date is the one the database computes' using errcode = 'insufficient_privilege';
    end if;
    if d #>> '{amounts,received,$n}' is distinct from new.amount_cents::text
       or d #>> '{amounts,paidToDate,$n}' is distinct from new.paid_to_date_cents::text
       or d #>> '{amounts,remaining,$n}' is distinct from greatest(new.contract_cents - v_cr - new.paid_to_date_cents, 0)::text then
      raise exception 'the stored document''s amounts are the ones the database computes' using errcode = 'insufficient_privilege';
    end if;
    v_over := greatest(new.paid_to_date_cents + v_cr - new.contract_cents, 0);
    if (v_cr > 0 and d #>> '{amounts,credits,$n}' is distinct from v_cr::text)
       or (v_cr = 0 and d #> '{amounts,credits}' is not null)
       or (v_over > 0 and d #>> '{amounts,overpaid,$n}' is distinct from v_over::text)
       or (v_over = 0 and d #> '{amounts,overpaid}' is not null) then
      raise exception 'the stored document''s credits and overpaid amount are the ones the database computes' using errcode = 'insufficient_privilege';
    end if;
    if d ->> 'installment' is distinct from new.installment_kind::text
       or d ->> 'receivedOn' is distinct from to_char(e.occurred_on, 'YYYY-MM-DD') then
      raise exception 'the stored document''s installment and day are the ones the ledger holds' using errcode = 'insufficient_privilege';
    end if;

  else
    select * into inv from payment_document x where x.company_id = new.company_id and x.id = new.corrects_document_id and x.agreement_id = a.id;
    if not found then
      raise exception 'a credit memo corrects a document on its own agreement' using errcode = 'foreign_key_violation';
    end if;
    if inv.kind <> 'invoice' then
      raise exception 'not_invoice: a credit memo corrects an invoice' using errcode = 'RT409';
    end if;
    if new.installment_kind is distinct from inv.installment_kind then
      raise exception 'the stored installment is the one the database computes' using errcode = 'insufficient_privilege';
    end if;
    select coalesce(sum(x.amount_cents), 0) into v_credits from payment_document x
     where x.company_id = new.company_id and x.corrects_document_id = inv.id and x.kind = 'credit_memo';
    if v_credits + new.amount_cents > inv.due_now_cents then
      raise exception 'exceeds_due: credits would exceed the invoice''s amount due' using errcode = 'RT409';
    end if;
    -- The credit rule: the schedule's credits never pass the installments through the corrected invoice's kind.
    select coalesce(sum(x.amount_cents), 0) into v_cum from installment x
     where x.company_id = new.company_id and x.schedule_id = inv.schedule_id and x.kind <= inv.installment_kind;
    if schedule_credit_cents(new.company_id, inv.schedule_id) + new.amount_cents > v_cum then
      raise exception 'exceeds_due: credits would exceed the installments invoiced' using errcode = 'RT409';
    end if;
    if d #>> '{amount,$n}' is distinct from new.amount_cents::text
       or d #>> '{corrects,installment}' is distinct from new.installment_kind::text
       or d #>> '{corrects,issuedOn}' is distinct from (inv.document_json::jsonb ->> 'issuedOn') then
      raise exception 'the stored document''s amount and the invoice it corrects are the ones the database computes' using errcode = 'insufficient_privilege';
    end if;
  end if;

  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function payment_document_guard() from public;
-- ---------- an invoiced schedule is replaced only by a change order's schedule ----------
-- The supersede of a schedule that has an invoice is allowed only for a new contract version (an accepted change). The
-- same version still gives schedule_invoiced. Its name sorts after payment_schedule_guard, which has taken the locks.
create or replace function payment_schedule_invoiced_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v_old_version uuid;
begin
  if new.supersedes_id is not null then
    select s.version_id into v_old_version from payment_schedule s where s.company_id = new.company_id and s.id = new.supersedes_id;
    -- Invoices are per agreement (above): after a change's schedule n+1 the invoices still sit on an earlier schedule, so the
    -- check reads the whole agreement, not only the schedule being replaced (A9 review B1).
    if new.version_id is not distinct from v_old_version and exists (
      select 1 from payment_document d where d.company_id = new.company_id and d.agreement_id = new.agreement_id and d.kind = 'invoice'
    ) then
      raise exception 'schedule_invoiced: the agreement has an invoice, so its schedule is not replaced' using errcode = 'RT409';
    end if;
  end if;
  return new;
end
$$;
revoke all on function payment_schedule_invoiced_guard() from public;

-- ---------- D2 (signed 2026-11-16): the change's schedule n+1 has deposit and progress unchanged and the final absorbs the change ----------
-- Checked at commit, when the installments are in. The refusals follow RESCHEDULE_REFUSALS in order.
create function payment_schedule_change_check() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  sup payment_schedule%rowtype;
  o_dep bigint; o_prog bigint; o_fin bigint; o_n integer;
  n_dep bigint; n_prog bigint; n_fin bigint; n_n integer;
begin
  select * into sup from payment_schedule x where x.company_id = new.company_id and x.id = new.supersedes_id;
  if not found or new.version_id is not distinct from sup.version_id then
    return null;  -- not a change order's schedule
  end if;
  select count(*), coalesce(sum(i.amount_cents) filter (where i.kind = 'deposit'), 0), coalesce(sum(i.amount_cents) filter (where i.kind = 'progress'), 0),
         coalesce(sum(i.amount_cents) filter (where i.kind = 'final'), 0)
    into o_n, o_dep, o_prog, o_fin from installment i where i.company_id = new.company_id and i.schedule_id = sup.id;
  select count(*), coalesce(sum(i.amount_cents) filter (where i.kind = 'deposit'), 0), coalesce(sum(i.amount_cents) filter (where i.kind = 'progress'), 0),
         coalesce(sum(i.amount_cents) filter (where i.kind = 'final'), 0)
    into n_n, n_dep, n_prog, n_fin from installment i where i.company_id = new.company_id and i.schedule_id = new.id;
  if o_n <> 3 or n_n <> 3 then
    -- Not a silent pass: a session that runs `set constraints ... immediate` checks before the installments are in (A9 review).
    raise exception 'change_schedule_shape: the change''s schedule and the one it replaces each need the three installments' using errcode = 'RT409';
  end if;
  if n_dep <> o_dep or n_prog <> o_prog or n_fin <> o_fin + (new.contract_cents - sup.contract_cents) then
    raise exception 'change_schedule_shape: a change keeps the deposit and progress installments and its final installment absorbs the change' using errcode = 'RT409';
  end if;
  if exists (select 1 from payment_document d where d.company_id = new.company_id and d.agreement_id = new.agreement_id
                and d.kind = 'invoice' and d.installment_kind = 'final') then
    raise exception 'final_invoiced: the final installment is invoiced, so a change cannot be absorbed' using errcode = 'RT409';
  end if;
  if exists (select 1 from payment_document d where d.company_id = new.company_id and d.agreement_id = new.agreement_id and d.kind = 'credit_memo') then
    raise exception 'schedule_has_credits: the agreement has a credit memo, so a change cannot be absorbed' using errcode = 'RT409';
  end if;
  if n_fin <= 0 then
    raise exception 'final_not_positive: the final installment after the change is not more than $0.00' using errcode = 'RT409';
  end if;
  if n_fin < installment_paid_cents(new.company_id, new.id, 'final') then
    raise exception 'final_below_paid: the final installment after the change is below what is already paid on it' using errcode = 'RT409';
  end if;
  return null;
end
$$;
revoke all on function payment_schedule_change_check() from public;
create constraint trigger payment_schedule_change_check after insert on payment_schedule deferrable initially deferred
  for each row when (new.supersedes_id is not null) execute function payment_schedule_change_check();

-- ---------- accepting a change: the money guard, before the acceptance is written ----------
-- Its name sorts before estimate_version_guard (and after estimate_version_change_accept_guard, which has checked the
-- evidence). With no executed agreement on the root, 026's guards refuse the move. With no schedule yet, nothing to absorb.
create function estimate_version_change_money_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  s payment_schedule%rowtype;
  s_final bigint;
  v_change bigint;
begin
  if old.state = 'accepted' then
    return new;  -- an accepted version never changes: estimate_version_guard refuses it
  end if;
  select * into a from agreement g where g.company_id = old.company_id and g.version_id = old.amends_id and g.state = 'executed' limit 1;
  if not found then
    return new;
  end if;
  perform lock_quote_chain(old.project_id, old.option_id);
  perform pg_advisory_xact_lock(hashtextextended('pay:' || a.id::text, 0));
  select * into s from payment_schedule x where x.company_id = old.company_id and x.agreement_id = a.id order by x.schedule_number desc limit 1;
  if not found then
    return new;
  end if;
  v_change := old.total_cents - contract_total_cents(old.company_id, a.id);
  select i.amount_cents into s_final from installment i where i.company_id = old.company_id and i.schedule_id = s.id and i.kind = 'final';
  if exists (select 1 from payment_document d where d.company_id = old.company_id and d.agreement_id = a.id and d.kind = 'invoice' and d.installment_kind = 'final') then
    raise exception 'final_invoiced: the final installment is invoiced, so a change cannot be absorbed' using errcode = 'RT409';
  end if;
  if exists (select 1 from payment_document d where d.company_id = old.company_id and d.agreement_id = a.id and d.kind = 'credit_memo') then
    raise exception 'schedule_has_credits: the agreement has a credit memo, so a change cannot be absorbed' using errcode = 'RT409';
  end if;
  if s_final + v_change <= 0 then
    raise exception 'final_not_positive: the final installment after the change is not more than $0.00' using errcode = 'RT409';
  end if;
  if s_final + v_change < installment_paid_cents(old.company_id, s.id, 'final') then
    raise exception 'final_below_paid: the final installment after the change is below what is already paid on it' using errcode = 'RT409';
  end if;
  return new;
end
$$;
revoke all on function estimate_version_change_money_guard() from public;
create trigger estimate_version_change_money_guard before update on estimate_version for each row
  when (new.state = 'accepted' and old.amends_id is not null) execute function estimate_version_change_money_guard();

-- ---------- the accepted change and its schedule commit together ----------
-- If the agreement has any schedule, its current schedule is bound to the contract version. One function, two deferred
-- constraint triggers: the acceptance of a change and the insert of a schedule.
create function contract_schedule_agree() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v_agreement uuid;
  v_schedule_version uuid;
begin
  if tg_table_name = 'estimate_version' then
    select g.id into v_agreement from agreement g where g.company_id = new.company_id and g.version_id = new.amends_id and g.state = 'executed' limit 1;
  else
    v_agreement := new.agreement_id;
  end if;
  if v_agreement is null then
    return null;
  end if;
  select s.version_id into v_schedule_version from payment_schedule s where s.company_id = new.company_id and s.agreement_id = v_agreement
   order by s.schedule_number desc limit 1;
  if found and v_schedule_version is distinct from agreement_contract_version(new.company_id, v_agreement) then
    raise exception 'contract_schedule_disagree: an accepted change and its new installment schedule commit together' using errcode = 'RT409';
  end if;
  return null;
end
$$;
revoke all on function contract_schedule_agree() from public;
create constraint trigger contract_schedule_agree_on_accept after update on estimate_version deferrable initially deferred
  for each row when (new.state = 'accepted' and new.amends_id is not null) execute function contract_schedule_agree();
create constraint trigger contract_schedule_agree_on_schedule after insert on payment_schedule deferrable initially deferred
  for each row execute function contract_schedule_agree();
