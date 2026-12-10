-- A35b: a store receipt's totals for a material order (the Materials screen's Costs tab, PG-RCPT). Append-only: a receipt is never changed.
-- A receipt holds subtotal, tax and total, always known (the sheet requires all three; tax may be $0), and an optional rebate, an expected
-- figure that never counts as a cost. The total is the subtotal plus the tax. A receipt is the order's job cost: the route writes a
-- 'committed' cost entry (kind 'material', the order named) for the total in the same transaction, and leaves it the order's only effective
-- committed cost: the newest effective committed entry of the order (any line) is corrected by it, and each other one by a known $0
-- no-charge entry, so the latest receipt counts and nothing counts twice. This guard checks that the named entry is such an entry (the
-- order's, committed, material, for the total). Supplier invoices, credits and payments write no cost entry.
-- Who: an active Owner/Admin or General contractor (as supplier_cost_event, 037). The order hold applies as it does for an invoice.
create table material_receipt (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  order_id uuid not null,
  subtotal_cents bigint not null check (subtotal_cents > 0),
  tax_cents bigint not null check (tax_cents >= 0),
  total_cents bigint not null check (total_cents > 0),
  rebate_cents bigint check (rebate_cents is null or rebate_cents >= 0),
  occurred_on date not null,
  job_document_id uuid,
  cost_entry_id uuid not null,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, cost_entry_id),
  foreign key (company_id, order_id) references material_order (company_id, id),
  foreign key (company_id, job_document_id) references job_document (company_id, id),
  foreign key (company_id, cost_entry_id) references cost_entry (company_id, id),
  constraint total_is_subtotal_plus_tax check (total_cents = subtotal_cents + tax_cents)
);
create index material_receipt_order_idx on material_receipt (company_id, order_id);

create function material_receipt_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  o material_order%rowtype;
  e cost_entry%rowtype;
begin
  if not is_active_member(new.company_id, array['owner_admin', 'general_contractor']::member_role[]) then
    raise exception 'only an active Owner/Admin or General contractor records a receipt' using errcode = 'insufficient_privilege';
  end if;
  select * into o from material_order x where x.company_id = new.company_id and x.id = new.order_id;
  if not found then
    raise exception 'a receipt belongs to an order in its own company' using errcode = 'foreign_key_violation';
  end if;
  perform lock_project_agreements(new.company_id, o.project_id);
  perform pg_advisory_xact_lock(hashtextextended('mat:' || o.id::text, 0));
  if new.job_document_id is not null and not exists (
       select 1 from job_document j where j.company_id = new.company_id and j.id = new.job_document_id and j.project_id = o.project_id) then
    raise exception 'a receipt''s document belongs to the order''s project' using errcode = 'check_violation';
  end if;
  if purchase_stage(new.company_id, o.project_id) = 'hold' then
    raise exception 'order_hold: nothing is bought while the order hold is on' using errcode = 'RT409';
  end if;
  select * into e from cost_entry x where x.company_id = new.company_id and x.id = new.cost_entry_id;
  if not found or e.material_order_id is distinct from new.order_id or e.project_id is distinct from o.project_id or e.state <> 'committed' or e.kind <> 'material'
     or e.amount_cents is distinct from new.total_cents then
    raise exception 'receipt_entry_mismatch: a receipt names a committed material cost entry of the order, for its total' using errcode = 'check_violation';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function material_receipt_guard() from public;

alter table material_receipt enable row level security;
alter table material_receipt force row level security;
create policy tenant on material_receipt using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on material_receipt to rooftec_app;
create trigger material_receipt_guard before insert on material_receipt for each row execute function material_receipt_guard();
-- "a15_" sorts before the guard, so the General contractor's job-scope reason answers first (042; the order's project comes from order_id).
create trigger a15_gc_job_scope before insert or update on material_receipt for each row execute function gc_job_scope_guard();
create trigger material_receipt_append_only before update or delete on material_receipt for each row execute function append_only();
create trigger material_receipt_no_truncate before truncate on material_receipt for each statement execute function append_only();
create trigger material_receipt_audit after insert on material_receipt for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on material_receipt for each statement execute function refuse_link_writes();
