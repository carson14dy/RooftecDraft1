-- 367 (Gates 3, measure and materials): material orders, an order's settings and suppliers pass an acknowledged warning (docs/spec/acknowledge.md,
-- "Trigger twins"; warning_acknowledged, 360). Carson, 2026-12-16: "Nothing for the owner should be blocked". The route (server/materials.ts)
-- records the press with requireAcknowledged before its write. Everything else in these functions is the live text, unchanged: roles, tenancy,
-- order_closed (a cancelled agreement, legal), not_executed, contract_version_moved, order_hold (legal), the copied warnings (FX06).
--
-- Functions redefined here, each from its LATEST live definition:
--   material_order_guard()          the one-order-per-change-version rule, as a trigger (it was a unique index, dropped below)
--   material_order_setting_guard()  122's text: fulfilment_decided and order_complete (121's fulfilment_locked and supplier_locked were
--                                   already replaced by 122 and are not here)
--   material_order_complete()       an over-delivered line is not "open": the open units are tested as > 0, not <> 0 (a count recorded past
--                                   the order, 366, must not leave the order never complete)
--   supplier_guard()                store 3192 (it was the check not_store_3192, dropped below)
--   material_order_effective()      121's text, except that the newest chosen pick-up or delivery wins over the one the order was made as (an
--                                   acknowledged change of a decided order must show; before, a decided order never had a setting row)
-- Keys and subjects (the route uses the same):
--   materials.change_already_ordered   subject ('estimate_version', the change version)
--   materials.fulfilment_decided, materials.order_complete   subject ('material_order', the order)
--   materials.store_3192               subject ('supplier', the supplier's id on a change; its idempotency key on a create)

-- A second order for one change order: a plain index now; material_order_guard asks for the press.
drop index material_order_one_per_change;
create index material_order_per_change on material_order (company_id, agreement_id, change_version_id) where source = 'change_order';

alter table supplier drop constraint not_store_3192;

create or replace function material_order_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  cv uuid;
  vw jsonb;
  ch estimate_version%rowtype;
begin
  if not is_active_member(new.company_id, array['owner_admin', 'general_contractor']::member_role[]) then
    raise exception 'only an active Owner/Admin or General contractor writes material orders' using errcode = 'insufficient_privilege';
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
    if new.source = 'change_order'
       and exists (select 1 from material_order x where x.company_id = new.company_id and x.agreement_id = new.agreement_id
                    and x.source = 'change_order' and x.change_version_id = new.change_version_id)
       and not warning_acknowledged('estimate_version', new.change_version_id::text, 'materials.change_already_ordered') then
      raise exception 'change_already_ordered: this change order already has its material order' using errcode = 'RT409';
    end if;
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function material_order_guard() from public;

create or replace function material_order_effective(p_company uuid, p_order uuid) returns table (supplier_id uuid, fulfilment text, setting_id uuid)
  language sql stable set search_path = public, pg_temp
  as $$
  select coalesce((select s.supplier_id from material_order_setting s where s.company_id = o.company_id and s.order_id = o.id and s.supplier_id is not null
                    order by s.seq desc limit 1), o.supplier_id),
         coalesce((select s.fulfilment from material_order_setting s where s.company_id = o.company_id and s.order_id = o.id and s.fulfilment is not null
                    order by s.seq desc limit 1), o.fulfilment),
         (select s.id from material_order_setting s where s.company_id = o.company_id and s.order_id = o.id order by s.seq desc limit 1)
    from material_order o where o.company_id = p_company and o.id = p_order
$$;
revoke all on function material_order_effective(uuid, uuid) from public;
grant execute on function material_order_effective(uuid, uuid) to rooftec_app;

create or replace function material_order_complete(p_company uuid, p_order uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$
  select exists (select 1 from material_order_line l where l.company_id = p_company and l.order_id = p_order)
     and not exists (select 1 from material_order_line l cross join lateral line_fulfilment(l.company_id, l.id) f
                      where l.company_id = p_company and l.order_id = p_order
                        and (l.ordered_units is null
                             -- open units as the design counts them: a return never reopens (returned units are only "returnable");
                             -- units counted past the order are no open units (never a negative that keeps the order open)
                             or f.ordered - (f.delivered + f.substitution_accepted) - f.shorted - f.cancelled > 0
                             or f.reorderable > 0))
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
  -- A pick-up or delivery order keeps what it was made as, unless the change is acknowledged.
  if new.fulfilment is not null and o.fulfilment <> 'undecided'
     and not warning_acknowledged('material_order', o.id::text, 'materials.fulfilment_decided') then
    raise exception 'fulfilment_decided: this order was made as pick-up or delivery and keeps it' using errcode = 'RT409';
  end if;
  if material_order_complete(new.company_id, o.id)
     and not warning_acknowledged('material_order', o.id::text, 'materials.order_complete') then
    raise exception 'order_complete: everything on this order is delivered, so its supplier and pick-up or delivery stay' using errcode = 'RT409';
  end if;
  select coalesce(max(s.seq), 0) + 1 into new.seq from material_order_setting s where s.company_id = new.company_id and s.order_id = new.order_id;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function material_order_setting_guard() from public;

create or replace function supplier_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not is_active_member(new.company_id, array['owner_admin', 'general_contractor']::member_role[]) then
    raise exception 'only an active Owner/Admin or General contractor changes suppliers' using errcode = 'insufficient_privilege';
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
  -- Menards East (store 3192, with or without spaces or leading zeros) is normally not used for orders (MAT-4, A3): acknowledged, it is kept.
  if new.store_ref is not null and ltrim(trim(new.store_ref), '0') = '3192'
     and (tg_op = 'INSERT' or new.store_ref is distinct from old.store_ref)
     -- A new supplier's press is recorded under sha256 hex of its idempotency key (keySubjectId, server/warnings.ts): a key may be 8 to 200
     -- characters and warning_ack.subject_id holds at most 80 (341). An update reads the supplier's id.
     and not warning_acknowledged('supplier',
           case when tg_op = 'INSERT' then encode(sha256(convert_to(new.idempotency_key, 'UTF8')), 'hex') else new.id::text end,
           'materials.store_3192') then
    raise exception 'store 3192 is not used for orders' using errcode = 'check_violation';
  end if;
  return new;
end
$$;
revoke all on function supplier_guard() from public;
