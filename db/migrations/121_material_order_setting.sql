-- A35: the supplier and the pick-up or delivery of a material order, chosen after the order exists (the Materials screen's Supplier
-- card, its Pickup/Delivery control and Place order). Append-only: the order row (030) is never changed. The newest row that sets a
-- field wins for that field, so a row may set the supplier, the fulfilment or both. Nothing here clears a supplier, and a fulfilment goes back to
-- 'undecided' only by choosing 'undecided'. The fulfilment is chosen only on an order created 'undecided' (the execution draft always is), which keeps the lien
-- delivery day of 030's material_event_day exact: that trigger still reads the order's own column and the event's received_as.
-- Who: an active Owner/Admin or General contractor (the guards of 030 as widened by 037). The order hold does NOT hold a choice (choosing
-- buys nothing); a cancelled agreement ('closed') does. The supplier is locked once the order has a purchase or a supplier invoice;
-- the fulfilment is locked once a delivery (delivered, delivered_wrong, substitution_accepted) is recorded.
create table material_order_setting (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  order_id uuid not null,
  supplier_id uuid,
  fulfilment text check (fulfilment is null or fulfilment in ('pickup', 'delivery', 'undecided')),
  -- Written by the guard under the order's lock: 1, 2, 3 ... per order, so the newest row is exact (now() is the transaction's start).
  seq bigint not null default 0,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, order_id, seq),
  foreign key (company_id, order_id) references material_order (company_id, id),
  foreign key (company_id, supplier_id) references supplier (company_id, id),
  constraint something_chosen check (supplier_id is not null or fulfilment is not null)
);

-- The supplier and fulfilment an order has now, and the head setting row (null when none). The fulfilment is 'undecided' until chosen.
create function material_order_effective(p_company uuid, p_order uuid) returns table (supplier_id uuid, fulfilment text, setting_id uuid)
  language sql stable set search_path = public, pg_temp
  as $$
  select coalesce((select s.supplier_id from material_order_setting s where s.company_id = o.company_id and s.order_id = o.id and s.supplier_id is not null
                    order by s.seq desc limit 1), o.supplier_id),
         case when o.fulfilment <> 'undecided' then o.fulfilment
              else coalesce((select s.fulfilment from material_order_setting s where s.company_id = o.company_id and s.order_id = o.id and s.fulfilment is not null
                              order by s.seq desc limit 1), 'undecided') end,
         (select s.id from material_order_setting s where s.company_id = o.company_id and s.order_id = o.id order by s.seq desc limit 1)
    from material_order o where o.company_id = p_company and o.id = p_order
$$;
revoke all on function material_order_effective(uuid, uuid) from public;
grant execute on function material_order_effective(uuid, uuid) to rooftec_app;

create function material_order_setting_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  o material_order%rowtype;
  eff record;
begin
  if not is_active_member(new.company_id, array['owner_admin', 'general_contractor']::member_role[]) then
    raise exception 'only an active Owner/Admin or General contractor chooses an order''s supplier and pick-up or delivery' using errcode = 'insufficient_privilege';
  end if;
  select * into o from material_order x where x.company_id = new.company_id and x.id = new.order_id;
  if not found then
    raise exception 'a setting belongs to an order in its own company' using errcode = 'foreign_key_violation';
  end if;
  perform lock_project_agreements(new.company_id, o.project_id);
  perform pg_advisory_xact_lock(hashtextextended('mat:' || o.id::text, 0));
  if purchase_stage(new.company_id, o.project_id) = 'closed' then
    raise exception 'order_closed: nothing is chosen on an order of a cancelled agreement' using errcode = 'RT409';
  end if;
  select * into eff from material_order_effective(new.company_id, new.order_id);
  -- A pick-up or delivery order keeps what it was made as. A value equal to the one the order has is no change: a second "Place order"
  -- repeats the supplier and the fulfilment it already has.
  if new.fulfilment is not null and o.fulfilment <> 'undecided' then
    raise exception 'fulfilment_decided: this order was made as pick-up or delivery and keeps it' using errcode = 'RT409';
  end if;
  if new.fulfilment is not null and new.fulfilment is distinct from eff.fulfilment
     and exists (select 1 from material_event e join material_order_line l on l.company_id = e.company_id and l.id = e.line_id
                  where l.company_id = new.company_id and l.order_id = o.id and e.kind in ('delivered', 'delivered_wrong', 'substitution_accepted')) then
    raise exception 'fulfilment_locked: material was already delivered on this order' using errcode = 'RT409';
  end if;
  if new.supplier_id is not null and new.supplier_id is distinct from eff.supplier_id then
    if exists (select 1 from material_event e join material_order_line l on l.company_id = e.company_id and l.id = e.line_id
                where l.company_id = new.company_id and l.order_id = o.id and e.kind = 'purchase')
       or exists (select 1 from supplier_cost_event s where s.company_id = new.company_id and s.order_id = o.id and s.kind = 'supplier_invoice') then
      raise exception 'supplier_locked: this order was bought or invoiced, so its supplier stays' using errcode = 'RT409';
    end if;
  end if;
  select coalesce(max(s.seq), 0) + 1 into new.seq from material_order_setting s where s.company_id = new.company_id and s.order_id = new.order_id;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function material_order_setting_guard() from public;

alter table material_order_setting enable row level security;
alter table material_order_setting force row level security;
create policy tenant on material_order_setting using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on material_order_setting to rooftec_app;
create trigger material_order_setting_guard before insert on material_order_setting for each row execute function material_order_setting_guard();
-- "a15_" sorts before the guard, so the General contractor's job-scope reason answers first (042; the order's project comes from order_id).
create trigger a15_gc_job_scope before insert or update on material_order_setting for each row execute function gc_job_scope_guard();
create trigger material_order_setting_append_only before update or delete on material_order_setting for each row execute function append_only();
create trigger material_order_setting_no_truncate before truncate on material_order_setting for each statement execute function append_only();
create trigger material_order_setting_audit after insert on material_order_setting for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on material_order_setting for each statement execute function refuse_link_writes();
