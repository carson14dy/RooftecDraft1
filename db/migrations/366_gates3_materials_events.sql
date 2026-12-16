-- 366 (Gates 3, measure and materials): material events, and reorders pass an acknowledged warning (docs/spec/acknowledge.md,
-- "Trigger twins"; warning_acknowledged, 360). Carson, 2026-12-16: "Nothing for the owner should be blocked". The route (server/materials.ts)
-- records the press with requireAcknowledged before its write; each refusal below lets the write through when the press is on record for the
-- same subject and key. Everything else in these functions is the live text, unchanged: roles, tenancy, order hold (legal), quantity_unknown
-- (measured-only), not_executed, corrects_mismatch.
--
-- Functions redefined here, each from its LATEST live definition (037's a14_widen had widened the first two in place):
--   material_event_guard()      over_fulfilled, substitution_exceeds_wrong, return_exceeds_delivered, and a return with no document
--                               (the table's returned_has_document check is dropped below; this function now says it)
--   material_order_line_guard() reorder_exceeds_unfulfilled
--   line_fulfilment()           the figures a reader subtracts, clamped so a count past the order never reads negative
-- Keys and subjects (the route uses the same):
--   materials.over_fulfilled, materials.substitution_exceeds_wrong, materials.return_exceeds_delivered, materials.return_without_document
--       subject ('material_order_line', the line)
--   materials.reorder_exceeds_unfulfilled   subject ('material_order_line', the line being reordered)

alter table material_event drop constraint returned_has_document;

create or replace function material_event_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  l material_order_line%rowtype;
  o material_order%rowtype;
  d bigint; w bigint; s bigint; c bigint; a bigint; r bigint; t bigint;
begin
  if not is_active_member(new.company_id, array['owner_admin', 'general_contractor']::member_role[]) then
    raise exception 'only an active Owner/Admin or General contractor records material events' using errcode = 'insufficient_privilege';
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
  if d + w + s + c > l.ordered_units + t + r
     and not warning_acknowledged('material_order_line', new.line_id::text, 'materials.over_fulfilled') then
    raise exception 'over_fulfilled: delivered, wrong, shorted and cancelled units pass what was ordered' using errcode = 'RT409';
  end if;
  if a + r > w and not warning_acknowledged('material_order_line', new.line_id::text, 'materials.substitution_exceeds_wrong') then
    raise exception 'substitution_exceeds_wrong: more substitutions decided than wrong units delivered' using errcode = 'RT409';
  end if;
  if t > d + a and not warning_acknowledged('material_order_line', new.line_id::text, 'materials.return_exceeds_delivered') then
    raise exception 'return_exceeds_delivered: more units returned than were delivered or accepted' using errcode = 'RT409';
  end if;
  -- A return names its document (the table's returned_has_document check, until 366); without it the press must be on record. Last, as the check was.
  if new.kind = 'returned' and new.job_document_id is null
     and not warning_acknowledged('material_order_line', new.line_id::text, 'materials.return_without_document') then
    raise exception 'a return names its document' using errcode = 'check_violation';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function material_event_guard() from public;

create or replace function material_order_line_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  o material_order%rowtype;
  oo material_order%rowtype;
  orig material_order_line%rowtype;
  event_product uuid;
  room bigint;
begin
  if not is_active_member(new.company_id, array['owner_admin', 'general_contractor']::member_role[]) then
    raise exception 'only an active Owner/Admin or General contractor writes material order lines' using errcode = 'insufficient_privilege';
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
    if new.ordered_units > room and not warning_acknowledged('material_order_line', orig.id::text, 'materials.reorder_exceeds_unfulfilled') then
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

-- One line's figures (030), the SQL twin of lineFulfilment. A count recorded past the order (acknowledged, above) must never make a reader
-- that subtracts it read a negative or a wrong figure: the fulfilled units are held between none and the ordered units, "still to come"
-- (outstanding) follows from that figure and is at least none, and the units waiting on a decision and the units that can be reordered are at
-- least none; so fulfilled plus outstanding never passes the ordered units, and order_outstanding_units,
-- order_pending_substitution, material_order_complete (367), the readiness line, and the change-order impact (which refuses fulfilled plus
-- outstanding past ordered) all stay sound. The raw counts (delivered, wrong, shorted, cancelled, returned ...) are unchanged.
create or replace function line_fulfilment(p_company uuid, p_line uuid)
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
         case when l.ou is null then null else greatest(0, least(s.d + s.sa - s.rt, l.ou)) end,
         case when l.ou is null then null else greatest(0, s.wr - s.sa - s.sr) end,
         case when l.ou is null then null else greatest(0, l.ou - greatest(0, least(s.d + s.sa - s.rt, l.ou)) - s.sh - s.ca) end,
         case when l.ou is null then null else greatest(0, s.sh + s.ca - r.re) end
    from l, s, r
$$;
revoke all on function line_fulfilment(uuid, uuid) from public;
grant execute on function line_fulfilment(uuid, uuid) to rooftec_app;
