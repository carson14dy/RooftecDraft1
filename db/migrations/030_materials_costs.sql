-- T15 materials and costs (C.7, FX06, FX08, CG14). Value lists (supplier kinds, fulfilment, order sources, event kinds) are
-- PROPOSED: Carson confirms them.
--   * supplier: revisioned, Owner/Admin only, business contact fields only; the Menards store 3192 is refused (MAT-4).
--   * material_order: append-only; one execution draft per agreement; its warnings are the contract version's, copied (FX06).
--   * material_order_line: append-only, written in its order's transaction; an unknown quantity or price names its constant.
--   * material_event: append-only; the fulfilment rules mirror lineFulfilment in packages/domain/src/materials.ts.
--   * supplier_cost_event and cost_entry: append-only; a supplier credit or any cost row never writes a quote or a payment row.
-- A11 changes to the draft (plan A11):
--   * Purchase writes wait for the order hold (order_hold_allows): a 'purchase' event, a reorder or change-order order, a supplier
--     invoice or payment, and every cost entry past 'estimated' (round 1: with or without an order named). Receipts, wrong
--     deliveries, returns, supplier credits and the execution draft are not purchases and never wait. Each guard first takes the
--     quote-chain locks of the project's agreements (lock_project_agreements), the locks a cancellation and a hold release take,
--     so a purchase cannot commit beside a concurrent cancellation.
--   * Hold scope (round 2): the hold (purchase_stage) refuses NEW purchases only: a 'purchase' event, a reorder or change-order
--     order (while the hold is on and on a cancelled or unsigned job), a supplier invoice or payment and an order-linked cost entry
--     past 'estimated' (while the hold is on), and a new order-linked 'committed' entry (also on a cancelled job). Paying or
--     invoicing a cost that already exists, and every cost that names no material order (labor, dump, permit, restocking), are never
--     held, so a cancelled job can still be paid and its crew labor still reaches the 1099.
--   * The last material delivery (plan 1.4f, Carson 2026-11-17): a 'delivered' event writes a 'delivery' material_day (028) on the
--     order's agreement, in the same transaction, so the lien reader sees it, only when the order is a delivery order, or the order is
--     undecided and the event says the material was delivered to the site (received_as). Anything else writes no day (the safe side:
--     a date too late is the dangerous mistake). A return and a supplier credit write no material day (round 1).
--   * Cost entries add up within a state unless an entry names the entry it corrects (corrects_id); a known $0 'no charge' entry
--     carries its reason; a material order needs a covering entry only when it has a purchase or a supplier invoice (round 2).
--   * One change-order order per change version (a unique index).
-- Locks: the quote chain, then 'mat:'||order id. No SECURITY DEFINER. Errors: RT409 for a conflict with the current state, 42501 for what is never
-- allowed, check_violation for a malformed row, foreign_key_violation for a reference outside the company.

-- ---------- supplier (revisioned) ----------
create table supplier (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  name text not null check (length(trim(name)) between 1 and 200),
  kind text not null check (kind in ('menards', 'local', 'other')),
  store_ref text check (store_ref is null or length(trim(store_ref)) between 1 and 40),
  phone text check (phone is null or length(trim(phone)) between 1 and 40),
  email text check (email is null or length(trim(email)) between 1 and 200),
  address_line text check (address_line is null or length(trim(address_line)) between 1 and 300),
  note text check (note is null or length(trim(note)) between 1 and 500),
  active boolean not null default true,
  revision integer not null default 1,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, idempotency_key),
  constraint not_store_3192 check (store_ref is distinct from '3192')
);

create function supplier_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin changes suppliers' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := app_user_id();
    new.created_at := now();
    new.created_xact := current_xact();
  elsif new.id is distinct from old.id or new.company_id is distinct from old.company_id or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at or new.created_xact is distinct from old.created_xact
     or new.idempotency_key is distinct from old.idempotency_key or new.request_sha256 is distinct from old.request_sha256 then
    raise exception 'a supplier''s identity and its entry record never change' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
revoke all on function supplier_guard() from public;

alter table supplier enable row level security;
alter table supplier force row level security;
create policy tenant on supplier using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on supplier to rooftec_app;
grant update (name, kind, store_ref, phone, email, address_line, note, active) on supplier to rooftec_app;

create trigger supplier_guard before insert or update on supplier for each row execute function supplier_guard();
create trigger supplier_revision before update on supplier for each row execute function bump_revision();
create trigger supplier_no_delete before delete on supplier for each row execute function append_only();
create trigger supplier_no_truncate before truncate on supplier for each statement execute function append_only();
create trigger supplier_audit after insert or update on supplier for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on supplier for each statement execute function refuse_link_writes();

-- ---------- material_order (append-only) ----------
create table material_order (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  agreement_id uuid not null,
  contract_version_id uuid not null,
  supplier_id uuid,
  fulfilment text not null check (fulfilment in ('pickup', 'delivery', 'undecided')),
  source text not null check (source in ('execution_draft', 'change_order', 'reorder')),
  change_version_id uuid,
  warnings jsonb not null check (jsonb_typeof(warnings) = 'array'),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  foreign key (company_id, contract_version_id) references estimate_version (company_id, id),
  foreign key (company_id, supplier_id) references supplier (company_id, id),
  foreign key (company_id, change_version_id) references estimate_version (company_id, id),
  constraint change_version_with_source check ((source = 'change_order') = (change_version_id is not null))
);
create index material_order_agreement_idx on material_order (company_id, agreement_id);
create unique index material_order_one_draft on material_order (company_id, agreement_id) where source = 'execution_draft';
-- A change version is ordered once (a second change-order order for the same change would double its units).
create unique index material_order_one_per_change on material_order (company_id, agreement_id, change_version_id) where source = 'change_order';

-- The quote-chain locks of every agreement of a project: the ones a cancellation and a hold release take (lock_quote_chain, 009).
-- Every purchase guard takes them before it reads the hold, so a purchase either commits before a concurrent cancellation or waits
-- for it and then sees the cancelled agreement. Order: the chain, then 'mat:'.
create function lock_project_agreements(p_company uuid, p_project uuid) returns void
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a record;
begin
  for a in select x.project_id, x.option_id from agreement x where x.company_id = p_company and x.project_id = p_project order by x.id loop
    perform lock_quote_chain(a.project_id, a.option_id);
  end loop;
end
$$;
revoke all on function lock_project_agreements(uuid, uuid) from public;
grant execute on function lock_project_agreements(uuid, uuid) to rooftec_app;

-- What the hold lets a NEW purchase do: 'open' (the hold is released: everything), 'hold' (an executed agreement whose hold is on:
-- every purchase write waits), 'closed' (no executed agreement: cancelled, void or none, as on a callback: no new purchase or
-- commitment, but a cost that exists is still invoiced and paid).
create function purchase_stage(p_company uuid, p_project uuid) returns text
  language sql stable set search_path = public, pg_temp
  as $$
  select case
    when order_hold_allows(p_company, p_project) then 'open'
    when exists (select 1 from agreement a where a.company_id = p_company and a.project_id = p_project and a.state = 'executed') then 'hold'
    else 'closed'
  end
$$;
revoke all on function purchase_stage(uuid, uuid) from public;
grant execute on function purchase_stage(uuid, uuid) to rooftec_app;

create function material_order_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  cv uuid;
  vw jsonb;
  ch estimate_version%rowtype;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin writes material orders' using errcode = 'insufficient_privilege';
  end if;
  perform lock_project_agreements(new.company_id, new.project_id);
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a material order belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if a.state <> 'executed' then
    raise exception 'not_executed: material orders are written on an executed agreement' using errcode = 'RT409';
  end if;
  if new.project_id is distinct from a.project_id then
    raise exception 'a material order is on its agreement''s project' using errcode = 'check_violation';
  end if;
  cv := agreement_contract_version(new.company_id, new.agreement_id);
  if cv is distinct from new.contract_version_id then
    raise exception 'contract_version_moved: the order names a version that is not the agreement''s current contract version' using errcode = 'RT409';
  end if;
  if new.source in ('reorder', 'change_order') and purchase_stage(new.company_id, new.project_id) <> 'open' then
    raise exception 'order_hold: nothing is bought while the order hold is on' using errcode = 'RT409';
  end if;
  select v.warnings into vw from estimate_version v where v.company_id = new.company_id and v.id = cv;
  if new.source = 'reorder' then
    if new.warnings is distinct from '[]'::jsonb then
      raise exception 'a reorder carries no warnings' using errcode = 'insufficient_privilege';
    end if;
  elsif new.warnings is distinct from vw then
    raise exception 'an order carries its version''s warnings as they are: copied, never edited (FX06)' using errcode = 'insufficient_privilege';
  end if;
  if new.change_version_id is not null then
    select * into ch from estimate_version v where v.company_id = new.company_id and v.id = new.change_version_id;
    if not found or ch.state <> 'accepted' or ch.amends_id is distinct from a.version_id or ch.project_id is distinct from a.project_id then
      raise exception 'a change-order order names an accepted version that amends the agreement''s root' using errcode = 'check_violation';
    end if;
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function material_order_guard() from public;

-- ---------- material_order_line (append-only, written with its order) ----------
create table material_order_line (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  order_id uuid not null,
  line_key text not null check (length(trim(line_key)) between 1 and 100),
  product_id uuid,
  sku text check (sku is null or length(trim(sku)) between 1 and 100),
  label text not null check (length(trim(label)) between 1 and 200),
  unit text not null check (length(trim(unit)) between 1 and 40),
  ordered_units bigint check (ordered_units is null or ordered_units > 0),
  quantity_unknown_reason text check (quantity_unknown_reason is null or length(trim(quantity_unknown_reason)) between 1 and 200),
  unit_cents bigint check (unit_cents is null or unit_cents > 0),
  price_unknown_reason text check (price_unknown_reason is null or length(trim(price_unknown_reason)) between 1 and 200),
  price_event_id uuid,
  reorder_of_line_id uuid,
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, order_id, line_key),
  foreign key (company_id, order_id) references material_order (company_id, id),
  foreign key (company_id, product_id) references product (company_id, id),
  foreign key (company_id, price_event_id) references price_event (company_id, id),
  foreign key (company_id, reorder_of_line_id) references material_order_line (company_id, id),
  constraint units_or_reason check ((ordered_units is null) <> (quantity_unknown_reason is null)),
  constraint price_or_reason check ((unit_cents is null) <> (price_unknown_reason is null)),
  constraint reorder_not_self check (reorder_of_line_id is distinct from id)
);
create index material_order_line_reorder_idx on material_order_line (company_id, reorder_of_line_id) where reorder_of_line_id is not null;

-- ---------- material_event (append-only) ----------
create table material_event (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  line_id uuid not null,
  kind text not null check (kind in ('purchase', 'supplier_ack', 'delivered', 'delivered_wrong', 'shorted', 'cancelled_by_supplier',
    'substitution_accepted', 'substitution_refused', 'returned')),
  units bigint not null check (units > 0),
  job_document_id uuid,
  occurred_on date not null,
  -- How a 'delivered' event's material was received, when the order's fulfilment is not decided: it decides whether the event is a lien delivery day.
  received_as text check (received_as is null or received_as in ('delivered_to_site', 'picked_up')),
  note text check (note is null or length(trim(note)) between 1 and 500),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, line_id) references material_order_line (company_id, id),
  foreign key (company_id, job_document_id) references job_document (company_id, id),
  constraint returned_has_document check (kind <> 'returned' or job_document_id is not null),
  constraint received_as_on_delivery check (received_as is null or kind = 'delivered')
);
create index material_event_line_idx on material_event (company_id, line_id);

-- ---------- supplier_cost_event (append-only) ----------
create table supplier_cost_event (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  order_id uuid not null,
  kind text not null check (kind in ('supplier_invoice', 'supplier_credit', 'supplier_payment')),
  amount_cents bigint not null check (amount_cents > 0),
  invoice_id uuid,
  occurred_on date not null,
  job_document_id uuid,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, order_id) references material_order (company_id, id),
  foreign key (company_id, invoice_id) references supplier_cost_event (company_id, id),
  foreign key (company_id, job_document_id) references job_document (company_id, id),
  constraint credit_names_invoice check (kind <> 'supplier_credit' or invoice_id is not null),
  constraint invoice_names_none check (kind <> 'supplier_invoice' or invoice_id is null)
);
create index supplier_cost_event_order_idx on supplier_cost_event (company_id, order_id);

-- ---------- cost_entry (append-only): a cost row never sums its states; costs.ts in the domain builds the views ----------
create table cost_entry (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  posts_to_project_id uuid not null,
  line_key text not null check (length(trim(line_key)) between 1 and 100),
  state text not null check (state in ('estimated', 'committed', 'invoiced', 'paid')),
  amount_cents bigint check (amount_cents is null or amount_cents >= 0),
  unknown_reason text check (unknown_reason is null or length(trim(unknown_reason)) between 1 and 200),
  -- A known $0 "no charge" (a free reorder, a goodwill replacement) says why. A typed zero is known, unlike unknown.
  no_charge_reason text check (no_charge_reason is null or length(trim(no_charge_reason)) between 1 and 200),
  crew_member_id uuid,
  material_order_id uuid,
  -- 'material' for a purchase of material (with or without an order named), 'other' for labor, dump, restocking and the like. The order
  -- hold refuses a material cost past 'estimated' whether or not it names an order; an entry that names an order is always material.
  kind text not null default 'other' check (kind in ('material', 'other')),
  -- The entry this one corrects (same project, line, state, crew member and order). Append-only: the corrected entry stays and stops counting.
  corrects_id uuid,
  paid_reference text check (paid_reference is null or length(trim(paid_reference)) between 1 and 200),
  note text check (note is null or length(trim(note)) between 1 and 500),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, posts_to_project_id) references project (company_id, id),
  foreign key (company_id, crew_member_id) references crew_member (company_id, id),
  foreign key (company_id, material_order_id) references material_order (company_id, id),
  foreign key (company_id, corrects_id) references cost_entry (company_id, id),
  constraint amount_or_reason check ((amount_cents is null) <> (unknown_reason is null)),
  constraint no_charge_is_zero check (no_charge_reason is null or coalesce(amount_cents = 0, false)),
  constraint zero_has_reason check (coalesce(amount_cents, 1) <> 0 or no_charge_reason is not null),
  constraint order_is_material check (material_order_id is null or kind = 'material'),
  constraint reference_when_paid check (paid_reference is null or state = 'paid'),
  constraint not_commission check (lower(trim(line_key)) not like '%commission%'),   -- commission is a share of the profit, never a cost line (W51)
  constraint not_permit_fee check (lower(trim(line_key)) <> 'permit_fee')           -- the permit fee is the permit record's cost line (W46), counted once
);
create index cost_entry_project_idx on cost_entry (company_id, project_id);
-- An entry is corrected once (the correction of a correction names the correction): two corrections of one entry would both count.
create unique index cost_entry_one_correction on cost_entry (company_id, corrects_id) where corrects_id is not null;

-- ---------- functions ----------
-- One line's figures, the SQL twin of lineFulfilment (packages/domain/src/materials.ts). The quantity unknown: the derived figures are null.
create function line_fulfilment(p_company uuid, p_line uuid)
  returns table (ordered bigint, delivered bigint, delivered_wrong bigint, shorted bigint, cancelled bigint, substitution_accepted bigint,
                 substitution_refused bigint, returned bigint, reordered bigint, fulfilled bigint, pending_substitution bigint,
                 outstanding bigint, reorderable bigint)
  language sql stable set search_path = public, pg_temp
  as $$
  with l as (
    select x.ordered_units as ou from material_order_line x where x.company_id = p_company and x.id = p_line
  ), s as (
    select coalesce(sum(e.units) filter (where e.kind = 'delivered'), 0)::bigint as d,
           coalesce(sum(e.units) filter (where e.kind = 'delivered_wrong'), 0)::bigint as wr,
           coalesce(sum(e.units) filter (where e.kind = 'shorted'), 0)::bigint as sh,
           coalesce(sum(e.units) filter (where e.kind = 'cancelled_by_supplier'), 0)::bigint as ca,
           coalesce(sum(e.units) filter (where e.kind = 'substitution_accepted'), 0)::bigint as sa,
           coalesce(sum(e.units) filter (where e.kind = 'substitution_refused'), 0)::bigint as sr,
           coalesce(sum(e.units) filter (where e.kind = 'returned'), 0)::bigint as rt
      from material_event e where e.company_id = p_company and e.line_id = p_line
  ), r as (
    select coalesce(sum(y.ordered_units), 0)::bigint as re
      from material_order_line y where y.company_id = p_company and y.reorder_of_line_id = p_line
  )
  select l.ou, s.d, s.wr, s.sh, s.ca, s.sa, s.sr, s.rt, r.re,
         case when l.ou is null then null else s.d + s.sa - s.rt end,
         case when l.ou is null then null else s.wr - s.sa - s.sr end,
         case when l.ou is null then null else l.ou - (s.d + s.sa - s.rt) - s.sh - s.ca end,
         case when l.ou is null then null else s.sh + s.ca - r.re end
    from l, s, r
$$;
revoke all on function line_fulfilment(uuid, uuid) from public;
grant execute on function line_fulfilment(uuid, uuid) to rooftec_app;

-- Units still to arrive on an order: null while any line's quantity is unknown (never 0).
create function order_outstanding_units(p_company uuid, p_order uuid) returns bigint
  language sql stable set search_path = public, pg_temp
  as $$
  select case when bool_or(l.ordered_units is null) then null else coalesce(sum(f.outstanding), 0)::bigint end
    from material_order_line l cross join lateral line_fulfilment(l.company_id, l.id) f
   where l.company_id = p_company and l.order_id = p_order
$$;
revoke all on function order_outstanding_units(uuid, uuid) from public;
grant execute on function order_outstanding_units(uuid, uuid) to rooftec_app;

-- Wrong-colour units waiting for a decision on an order (0 when none).
create function order_pending_substitution(p_company uuid, p_order uuid) returns bigint
  language sql stable set search_path = public, pg_temp
  as $$
  select coalesce(sum(f.pending_substitution), 0)::bigint
    from material_order_line l cross join lateral line_fulfilment(l.company_id, l.id) f
   where l.company_id = p_company and l.order_id = p_order
$$;
revoke all on function order_pending_substitution(uuid, uuid) from public;
grant execute on function order_pending_substitution(uuid, uuid) to rooftec_app;

-- A cost row posts to its own project. A later migration replaces this body to allow a callback's original project.
create function cost_posts_to_allowed(p_company uuid, p_project uuid, p_posts_to uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$ select p_posts_to = p_project $$;
revoke all on function cost_posts_to_allowed(uuid, uuid, uuid) from public;
grant execute on function cost_posts_to_allowed(uuid, uuid, uuid) to rooftec_app;

-- ---------- guards ----------
create function material_order_line_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  o material_order%rowtype;
  oo material_order%rowtype;
  orig material_order_line%rowtype;
  event_product uuid;
  room bigint;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin writes material order lines' using errcode = 'insufficient_privilege';
  end if;
  select * into o from material_order x where x.company_id = new.company_id and x.id = new.order_id;
  if not found then
    raise exception 'a line belongs to an order in its own company' using errcode = 'foreign_key_violation';
  end if;
  if o.created_xact is distinct from current_xact() then
    raise exception 'lines are written with their order, in the same transaction' using errcode = 'insufficient_privilege';
  end if;
  if (new.reorder_of_line_id is not null) is distinct from (o.source = 'reorder') then
    raise exception 'a reorder line is on a reorder order, and only there' using errcode = 'check_violation';
  end if;
  if new.price_event_id is not null and new.product_id is not null then
    select p.product_id into event_product from price_event p where p.company_id = new.company_id and p.id = new.price_event_id;
    if found and event_product is distinct from new.product_id then
      raise exception 'the pinned price event is for the line''s product' using errcode = 'check_violation';
    end if;
  end if;
  if new.reorder_of_line_id is not null then
    select * into orig from material_order_line x where x.company_id = new.company_id and x.id = new.reorder_of_line_id;
    if not found then
      raise exception 'a reorder names a line in its own company' using errcode = 'foreign_key_violation';
    end if;
    select * into oo from material_order x where x.company_id = new.company_id and x.id = orig.order_id;
    if oo.agreement_id is distinct from o.agreement_id then
      raise exception 'a reorder names a line of an order on the same agreement' using errcode = 'check_violation';
    end if;
    if new.ordered_units is null then
      raise exception 'a reorder line has a known number of units' using errcode = 'check_violation';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('mat:' || orig.order_id::text, 0));
    if orig.ordered_units is null then
      raise exception 'quantity_unknown: the original line''s quantity is not known' using errcode = 'RT409';
    end if;
    select f.reorderable into room from line_fulfilment(new.company_id, orig.id) f;
    if new.ordered_units > room then
      raise exception 'reorder_exceeds_unfulfilled: a reorder covers only units the supplier shorted or cancelled and nobody has reordered' using errcode = 'RT409';
    end if;
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function material_order_line_guard() from public;

create function material_event_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  l material_order_line%rowtype;
  o material_order%rowtype;
  d bigint; w bigint; s bigint; c bigint; a bigint; r bigint; t bigint;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin records material events' using errcode = 'insufficient_privilege';
  end if;
  select * into l from material_order_line x where x.company_id = new.company_id and x.id = new.line_id;
  if not found then
    raise exception 'an event belongs to a line in its own company' using errcode = 'foreign_key_violation';
  end if;
  select * into o from material_order x where x.company_id = new.company_id and x.id = l.order_id;
  perform lock_project_agreements(new.company_id, o.project_id);
  perform pg_advisory_xact_lock(hashtextextended('mat:' || o.id::text, 0));
  if new.job_document_id is not null and not exists (
       select 1 from job_document j where j.company_id = new.company_id and j.id = new.job_document_id and j.project_id = o.project_id) then
    raise exception 'an event''s document belongs to the order''s project' using errcode = 'check_violation';
  end if;
  if new.kind = 'purchase' and purchase_stage(new.company_id, o.project_id) <> 'open' then
    raise exception 'order_hold: nothing is bought while the order hold is on' using errcode = 'RT409';
  end if;
  if l.ordered_units is null then
    raise exception 'quantity_unknown: the line''s quantity is not known' using errcode = 'RT409';
  end if;
  -- The sums include this event. Purchase and supplier_ack carry units but never count (lineFulfilment).
  select coalesce(sum(e.units) filter (where e.kind = 'delivered'), 0), coalesce(sum(e.units) filter (where e.kind = 'delivered_wrong'), 0),
         coalesce(sum(e.units) filter (where e.kind = 'shorted'), 0), coalesce(sum(e.units) filter (where e.kind = 'cancelled_by_supplier'), 0),
         coalesce(sum(e.units) filter (where e.kind = 'substitution_accepted'), 0), coalesce(sum(e.units) filter (where e.kind = 'substitution_refused'), 0),
         coalesce(sum(e.units) filter (where e.kind = 'returned'), 0)
    into d, w, s, c, a, r, t
    from material_event e where e.company_id = new.company_id and e.line_id = new.line_id;
  d := d + case new.kind when 'delivered' then new.units else 0 end;
  w := w + case new.kind when 'delivered_wrong' then new.units else 0 end;
  s := s + case new.kind when 'shorted' then new.units else 0 end;
  c := c + case new.kind when 'cancelled_by_supplier' then new.units else 0 end;
  a := a + case new.kind when 'substitution_accepted' then new.units else 0 end;
  r := r + case new.kind when 'substitution_refused' then new.units else 0 end;
  t := t + case new.kind when 'returned' then new.units else 0 end;
  if d + w + s + c > l.ordered_units + t + r then
    raise exception 'over_fulfilled: delivered, wrong, shorted and cancelled units pass what was ordered' using errcode = 'RT409';
  end if;
  if a + r > w then
    raise exception 'substitution_exceeds_wrong: more substitutions decided than wrong units delivered' using errcode = 'RT409';
  end if;
  if t > d + a then
    raise exception 'return_exceeds_delivered: more units returned than were delivered or accepted' using errcode = 'RT409';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function material_event_guard() from public;

create function supplier_cost_event_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  o material_order%rowtype;
  inv supplier_cost_event%rowtype;
  credited bigint;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin records supplier costs' using errcode = 'insufficient_privilege';
  end if;
  select * into o from material_order x where x.company_id = new.company_id and x.id = new.order_id;
  if not found then
    raise exception 'a supplier cost belongs to an order in its own company' using errcode = 'foreign_key_violation';
  end if;
  perform lock_project_agreements(new.company_id, o.project_id);
  perform pg_advisory_xact_lock(hashtextextended('mat:' || o.id::text, 0));
  if new.job_document_id is not null and not exists (
       select 1 from job_document j where j.company_id = new.company_id and j.id = new.job_document_id and j.project_id = o.project_id) then
    raise exception 'a supplier cost''s document belongs to the order''s project' using errcode = 'check_violation';
  end if;
  if new.kind in ('supplier_invoice', 'supplier_payment') and purchase_stage(new.company_id, o.project_id) = 'hold' then
    raise exception 'order_hold: nothing is bought while the order hold is on' using errcode = 'RT409';
  end if;
  if new.invoice_id is not null then
    select * into inv from supplier_cost_event x where x.company_id = new.company_id and x.id = new.invoice_id;
    if not found or inv.order_id is distinct from new.order_id or inv.kind <> 'supplier_invoice' then
      raise exception 'invoice_id names a supplier invoice of the same order' using errcode = 'check_violation';
    end if;
    if new.kind = 'supplier_credit' then
      select coalesce(sum(x.amount_cents), 0) into credited from supplier_cost_event x
       where x.company_id = new.company_id and x.invoice_id = new.invoice_id and x.kind = 'supplier_credit';
      if credited + new.amount_cents > inv.amount_cents then
        raise exception 'credit_exceeds_invoice: credits on an invoice never pass its amount' using errcode = 'RT409';
      end if;
    end if;
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function supplier_cost_event_guard() from public;

create function cost_entry_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  stage text;
  c cost_entry%rowtype;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin records costs' using errcode = 'insufficient_privilege';
  end if;
  if not cost_posts_to_allowed(new.company_id, new.project_id, new.posts_to_project_id) then
    raise exception 'posts_to_not_allowed: a cost posts to its own project' using errcode = 'check_violation';
  end if;
  -- The hold refuses a NEW material cost, with or without an order named, and never a cost of another kind (labor, dump, permit,
  -- restocking). In 'hold' every material entry past 'estimated' waits; in 'closed' (cancelled or no agreement) a new material
  -- commitment is refused, while an invoice, a payment and a correction of a cost that exists (even to a $0 no-charge entry) go through.
  if new.material_order_id is not null then
    new.kind := 'material';
  end if;
  if new.kind = 'material' and new.state <> 'estimated' then
    perform lock_project_agreements(new.company_id, new.project_id);
    stage := purchase_stage(new.company_id, new.project_id);
    if stage = 'hold' or (stage = 'closed' and new.state = 'committed' and new.corrects_id is null) then
      raise exception 'order_hold: nothing new is bought or committed while the order hold is on or after the agreement is cancelled' using errcode = 'RT409';
    end if;
  end if;
  if new.corrects_id is not null then
    select * into c from cost_entry x where x.company_id = new.company_id and x.id = new.corrects_id;
    if not found
       or c.project_id is distinct from new.project_id or c.line_key is distinct from new.line_key or c.state is distinct from new.state
       or c.crew_member_id is distinct from new.crew_member_id or c.material_order_id is distinct from new.material_order_id
       or c.kind is distinct from new.kind then
      raise exception 'corrects_mismatch: a correction names an entry of the same project, line, state, crew member and order' using errcode = 'check_violation';
    end if;
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function cost_entry_guard() from public;

-- ---------- the last material delivery (plan 1.4f): a recorded delivery writes its material_day in the same transaction ----------
-- Only a 'delivered' event that is a delivery to the site writes a day (a pick-up never moves the date, plan 1.4f). A return and a
-- supplier credit write no lien day at all (they are not deliveries), so they never touch material_day and stay recordable on a
-- cancelled job.
create function material_event_day() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  ag uuid;
  ful text;
begin
  if new.kind <> 'delivered' then
    return new;
  end if;
  select o.agreement_id, o.fulfilment into ag, ful from material_order_line l join material_order o on o.company_id = l.company_id and o.id = l.order_id
   where l.company_id = new.company_id and l.id = new.line_id;
  -- A pick-up order never writes a day. A delivery order writes one unless the event says it was picked up. An undecided order (the
  -- execution draft always is) writes one only when the event says the material was delivered to the site: no stated receipt, no day.
  if ful = 'pickup' or new.received_as = 'picked_up' or (ful = 'undecided' and new.received_as is distinct from 'delivered_to_site') then
    return new;
  end if;
  insert into material_day (company_id, agreement_id, kind, occurred_on, note, idempotency_key, request_sha256)
  values (new.company_id, ag, 'delivery', new.occurred_on, 'from material event ' || new.id::text, 'md:' || new.id::text,
          encode(sha256(convert_to('material_event:' || new.id::text, 'UTF8')), 'hex'));
  return new;
end
$$;
revoke all on function material_event_day() from public;

-- ---------- row-level security, grants and triggers for the append-only tables ----------
do $$
declare t text;
begin
  foreach t in array array['material_order', 'material_order_line', 'material_event', 'supplier_cost_event', 'cost_entry'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
    execute format('grant select, insert on %I to rooftec_app', t);
    execute format('create trigger %I before insert on %I for each row execute function %I()', t || '_guard', t, t || '_guard');
    execute format('create trigger %I before update or delete on %I for each row execute function append_only()', t || '_append_only', t);
    execute format('create trigger %I before truncate on %I for each statement execute function append_only()', t || '_no_truncate', t);
    execute format('create trigger %I after insert on %I for each row execute function audit_row()', t || '_audit', t);
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t);
  end loop;
end
$$;

-- After the audit trigger, so the event's own audit row comes first. The day's guard needs the same Owner/Admin the event's guard did.
create trigger material_event_day after insert on material_event for each row execute function material_event_day();
