-- 353 (gates2 payments): the payment documents' rules become warnings the person acknowledges (Carson, 2026-12-16: "For legal things I want an
-- acknowledge button but nevers stops you. Only warns with acknowledge"; "Nothing for the owner should be blocked"; docs/spec/acknowledge.md).
-- payment_document_guard (as 027 has it) lets a write through when the press is on record in warning_ack (warning_acknowledged(), migration 360):
--   * payment.invoice_not_executed       an invoice on an agreement that is not executed            (subject: the agreement)
--   * payment.credit_memo_not_executed   a credit memo on an agreement that is not executed or cancelled (subject: the invoice it corrects, where the route asks it with credit_exceeds_due)
--   * payment.record_not_executed        the receipt of a payment that was recorded on such an agreement (the payment's own warning)
--   * payment.second_invoice             an invoice for an installment that already has one             (subject: the agreement)
--   * payment.credit_exceeds_due         credits that pass the invoice's amount due (subject: the invoice)
-- One invoice per installment is no longer a unique index: the guard still refuses a second one without the press, and the press writes it.
-- Kept as they were: no_schedule, nothing_due, not_invoice, credits past the installments invoiced through the invoice (the ledger holds no credit beyond what was
-- invoiced, so it cannot be shown) and internal_figure (the R8 backstop: nothing internal prints on a customer document).
-- The function text is read from the database and only the named refusals change; the check fails loudly if a text is not found exactly once.

create function pg_temp.patch_once(p_function regprocedure, p_from text, p_to text, p_label text) returns void
  language plpgsql as $$
declare
  def text := pg_get_functiondef(p_function);
begin
  if (length(def) - length(replace(def, p_from, ''))) / length(p_from) <> 1 then
    raise exception '353: % is not in % exactly once', p_label, p_function::text;
  end if;
  execute replace(def, p_from, p_to);
end
$$;

drop index payment_document_one_invoice_per_agreement;
create index payment_document_invoice_per_agreement on payment_document (company_id, agreement_id, installment_kind) where kind = 'invoice';

select pg_temp.patch_once('payment_document_guard()'::regprocedure,
  $q$  if new.kind = 'invoice' and a.state <> 'executed' then
    raise exception 'not_executed: an invoice is written on an executed agreement' using errcode = 'RT409';
  elsif a.state not in ('executed', 'cancelled') then$q$,
  $q$  if new.kind = 'invoice' and a.state <> 'executed' and not warning_acknowledged('agreement', a.id::text, 'payment.invoice_not_executed') then
    raise exception 'not_executed: an invoice is written on an executed agreement' using errcode = 'RT409';
  elsif new.kind <> 'invoice' and a.state not in ('executed', 'cancelled')
        and not (case when new.kind = 'credit_memo' then warning_acknowledged('payment_document', new.corrects_document_id::text, 'payment.credit_memo_not_executed')
                      else warning_acknowledged('agreement', a.id::text, 'payment.record_not_executed') end) then$q$,
  'the not-executed refusal');

select pg_temp.patch_once('payment_document_guard()'::regprocedure,
  $q$and x.kind = 'invoice' and x.installment_kind = new.installment_kind) then
    raise exception 'already_invoiced:$q$,
  $q$and x.kind = 'invoice' and x.installment_kind = new.installment_kind)
     and not warning_acknowledged('agreement', a.id::text, 'payment.second_invoice') then
    raise exception 'already_invoiced:$q$,
  'the already-invoiced refusal');

select pg_temp.patch_once('payment_document_guard()'::regprocedure,
  $q$    if v_credits + new.amount_cents > inv.due_now_cents then$q$,
  $q$    if v_credits + new.amount_cents > inv.due_now_cents and not warning_acknowledged('payment_document', inv.id::text, 'payment.credit_exceeds_due') then$q$,
  'the credit-over-due refusal');


drop function pg_temp.patch_once(regprocedure, text, text, text);
