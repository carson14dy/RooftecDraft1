-- A35 order settings, locks aligned with the Materials screen (the design's pgFulDo and pgSupChange end at "complete", not at the first
-- delivery, purchase or invoice). Migration 121 is applied, so the guard is replaced here and 121 stays as it was.
-- The supplier and the fulfilment may change until the ORDER IS COMPLETE: the order has lines, every line's quantity is known, and no line
-- has units still to arrive (ordered less delivered and accepted substitutions, shorted and cancelled; a return never reopens an order, as
-- in the design's `open`) or units shorted or cancelled that nobody reordered (line_fulfilment, 030). A line with an unknown quantity means
-- not complete (never zero), and so does an order with no lines (conservative). Kept from 121: the fulfilment only on an order made 'undecided'; a cancelled agreement ('closed') refuses;
-- the order hold does not stop a choice; only an active Owner/Admin or General contractor writes. The lien delivery day stays exact because
-- each delivery event stores its own received_as when it is recorded, and a later change of the choice never rewrites an event.
create function material_order_complete(p_company uuid, p_order uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$
  select exists (select 1 from material_order_line l where l.company_id = p_company and l.order_id = p_order)
     and not exists (select 1 from material_order_line l cross join lateral line_fulfilment(l.company_id, l.id) f
                      where l.company_id = p_company and l.order_id = p_order
                        and (l.ordered_units is null
                             -- open units as the design counts them: a return never reopens (returned units are only "returnable")
                             or f.ordered - (f.delivered + f.substitution_accepted) - f.shorted - f.cancelled <> 0
                             or f.reorderable <> 0))
$$;
revoke all on function material_order_complete(uuid, uuid) from public;
grant execute on function material_order_complete(uuid, uuid) to rooftec_app;

create or replace function material_order_setting_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  o material_order%rowtype;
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
  -- A pick-up or delivery order keeps what it was made as.
  if new.fulfilment is not null and o.fulfilment <> 'undecided' then
    raise exception 'fulfilment_decided: this order was made as pick-up or delivery and keeps it' using errcode = 'RT409';
  end if;
  if material_order_complete(new.company_id, o.id) then
    raise exception 'order_complete: everything on this order is delivered, so its supplier and pick-up or delivery stay' using errcode = 'RT409';
  end if;
  select coalesce(max(s.seq), 0) + 1 into new.seq from material_order_setting s where s.company_id = new.company_id and s.order_id = new.order_id;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
