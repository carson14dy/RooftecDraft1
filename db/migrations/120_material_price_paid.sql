-- A35: the price paid on a purchase event. The line's unit_cents stays the pricebook price (pinned by price_event_id) and is never changed.
-- Both paid fields empty means "not entered" (unknown, never zero). A price paid is above zero; a missing one may say why.
-- Material events are append-only (030), so the columns are written with the purchase and never updated. Grants and the guard
-- in 030 are table-level, so no change to them is needed.
alter table material_event
  add column paid_unit_cents bigint check (paid_unit_cents is null or paid_unit_cents > 0),
  add column paid_price_unknown_reason text check (paid_price_unknown_reason is null or length(trim(paid_price_unknown_reason)) between 1 and 200),
  add column purchase_ref text check (purchase_ref is null or length(trim(purchase_ref)) between 1 and 100),
  add constraint paid_only_on_purchase check (kind = 'purchase' or (paid_unit_cents is null and paid_price_unknown_reason is null and purchase_ref is null)),
  add constraint paid_price_or_reason check (paid_unit_cents is null or paid_price_unknown_reason is null);
