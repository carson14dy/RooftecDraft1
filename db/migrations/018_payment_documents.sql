-- T14 (P4, P18, C.2, invariant 2): invoices, receipts and credit memos stored byte for byte. The database recomputes
-- each money figure from the schedule and the ledger, so a forged figure is refused. An invoice or a receipt is never
-- proof of settlement: collected reads payment_event only (017), never these rows.

-- ---------- payment_document ----------
create table payment_document (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  agreement_id uuid not null,
  schedule_id uuid not null,
  kind payment_document_kind not null,
  installment_kind installment_kind not null,        -- the invoice's installment; a receipt's event's; a credit memo's invoice's
  payment_event_id uuid,                              -- receipt only
  corrects_document_id uuid,                          -- credit memo only
  schema text not null,
  media_type text not null default 'application/pdf' check (media_type = 'application/pdf'),
  renderer text not null default 'rooftec-textpdf/1' check (renderer = 'rooftec-textpdf/1'),
  contract_cents bigint not null check (contract_cents > 0),
  paid_to_date_cents bigint check (paid_to_date_cents is null or paid_to_date_cents >= 0),
  due_now_cents bigint check (due_now_cents is null or due_now_cents >= 0),
  amount_cents bigint check (amount_cents is null or amount_cents > 0),
  number text,
  number_unknown_reason text check (number_unknown_reason is null or length(trim(number_unknown_reason)) between 1 and 200),
  document_json text not null,
  document_json_sha256 text not null,
  pdf bytea not null,
  byte_size integer not null,
  sha256 text not null,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  foreign key (company_id, schedule_id) references payment_schedule (company_id, id),
  foreign key (company_id, payment_event_id) references payment_event (company_id, id),
  foreign key (company_id, corrects_document_id) references payment_document (company_id, id),
  constraint number_or_reason check ((number is null) = (number_unknown_reason is not null)),
  constraint kind_schema check ((kind = 'invoice' and schema = 'rooftec.invoice/1') or (kind = 'receipt' and schema = 'rooftec.receipt/1')
                                or (kind = 'credit_memo' and schema = 'rooftec.credit-memo/1')),
  constraint kind_fields check (
    (kind = 'invoice' and payment_event_id is null and corrects_document_id is null and paid_to_date_cents is not null and due_now_cents is not null and amount_cents is null)
    or (kind = 'receipt' and payment_event_id is not null and corrects_document_id is null and paid_to_date_cents is not null and due_now_cents is null and amount_cents is not null)
    or (kind = 'credit_memo' and payment_event_id is null and corrects_document_id is not null and paid_to_date_cents is null and due_now_cents is null and amount_cents is not null)),
  constraint document_json_hash check (document_json_sha256 = encode(sha256(convert_to(document_json, 'UTF8')), 'hex')),
  constraint pdf_shape check (octet_length(pdf) between 5 and 2000000 and substring(pdf from 1 for 5) = '\x255044462d'::bytea),
  constraint pdf_size check (byte_size = octet_length(pdf)),
  constraint pdf_hash check (sha256 = encode(sha256(pdf), 'hex'))
);
-- One invoice per installment of a schedule, and one receipt per payment.
create unique index payment_document_one_invoice on payment_document (company_id, schedule_id, installment_kind) where kind = 'invoice';
create unique index payment_document_one_receipt on payment_document (company_id, payment_event_id) where kind = 'receipt';
create index payment_document_agreement_idx on payment_document (company_id, agreement_id);

-- Credit memos on the schedule's invoices (the credit rule: a credit lowers what the customer owes on later invoices
-- and what a receipt shows as remaining). Counted per schedule, and per installment kind for a paid-ness check.
create function schedule_credit_cents(p_company uuid, p_schedule uuid) returns bigint
  language sql stable set search_path = public, pg_temp
  as $$
    select coalesce(sum(m.amount_cents), 0)::bigint
      from payment_document m
      join payment_document i on i.company_id = m.company_id and i.id = m.corrects_document_id
     where m.company_id = p_company and m.kind = 'credit_memo' and i.kind = 'invoice' and i.schedule_id = p_schedule
  $$;
revoke all on function schedule_credit_cents(uuid, uuid) from public;
grant execute on function schedule_credit_cents(uuid, uuid) to rooftec_app;

create function installment_credit_cents(p_company uuid, p_schedule uuid, p_kind installment_kind) returns bigint
  language sql stable set search_path = public, pg_temp
  as $$
    select coalesce(sum(m.amount_cents), 0)::bigint
      from payment_document m
      join payment_document i on i.company_id = m.company_id and i.id = m.corrects_document_id
     where m.company_id = p_company and m.kind = 'credit_memo' and i.kind = 'invoice'
       and i.schedule_id = p_schedule and i.installment_kind = p_kind
  $$;
revoke all on function installment_credit_cents(uuid, uuid, installment_kind) from public;
grant execute on function installment_credit_cents(uuid, uuid, installment_kind) to rooftec_app;

-- Every figure and field in the stored JSON is recomputed here. A bigint in the JSON is {"$n":"<decimal>"}.
create function payment_document_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  s payment_schedule%rowtype;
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
  if new.schedule_id <> s.id then
    raise exception 'a payment document is for the agreement''s current schedule' using errcode = 'check_violation';
  end if;
  if new.contract_cents is distinct from s.contract_cents then
    raise exception 'the stored contract is the one the database computes' using errcode = 'insufficient_privilege';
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

create trigger payment_document_guard before insert on payment_document for each row execute function payment_document_guard();
create trigger payment_document_append_only before update or delete on payment_document for each row execute function append_only();
create trigger payment_document_no_truncate before truncate on payment_document for each statement execute function append_only();
create trigger payment_document_audit after insert on payment_document for each row execute function audit_row_except('pdf', 'document_json');
create trigger refuse_link_writes before insert or update or delete on payment_document for each statement execute function refuse_link_writes();

alter table payment_document enable row level security;
alter table payment_document force row level security;
create policy tenant on payment_document using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on payment_document to rooftec_app;

-- ---------- no supersede once invoiced ----------
-- A schedule that has an invoice is not replaced; adjustment invoices come with change orders (T15). Its name sorts after
-- payment_schedule_guard, which has already taken the locks.
create function payment_schedule_invoiced_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if new.supersedes_id is not null and exists (
    select 1 from payment_document d where d.company_id = new.company_id and d.schedule_id = new.supersedes_id and d.kind = 'invoice'
  ) then
    raise exception 'schedule_invoiced: the current schedule has an invoice, so it is not replaced (adjustment invoices come with change orders, T15)' using errcode = 'RT409';
  end if;
  return new;
end
$$;
revoke all on function payment_schedule_invoiced_guard() from public;
create trigger payment_schedule_invoiced_guard before insert on payment_schedule for each row execute function payment_schedule_invoiced_guard();
