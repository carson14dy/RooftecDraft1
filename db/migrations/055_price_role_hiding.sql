-- 055: who sees what, in the database, and the General contractor's supplier prices (A43; plan 1.4a, 1.4c rule 3, parts 3 and 4).
--
-- 1. Role-limited views (the two over tables the runtime role may no longer read run with the owner's rights, and the owner bypasses row-level
--    security, so each view filters by the acting company itself, company_id = app_company_id(), as the 051 views do; the role tests read the acting member) (the 051 pattern; policies stay in the one house shape, so hiding is done by views and not by extra policies):
--    custom_rate_visible    custom_rate without the customer base rates (PRC-*) for the General contractor and Crew, and without any
--                           row for Crew. A General contractor whom the Owner gave the Customer amounts area (stored role or person
--                           change) still sees them. The server reads custom prices from this view; the base table is no longer
--                           readable by request SQL (writes go to the table; the guard below checks them).
--    standing_price_visible Owner/Admin only.
--    price_event_visible    price_event with price_cents and the typed price-bearing text (source, reason) emptied for a role without
--                           cost.read (Crew, and Sales or a Project manager without "Sees internal costs"). The base table stays
--                           readable: the product states, the stale-price check and the quote engine read the amount on the server
--                           and send an amount only with cost.read. New readers that send rows on use the view.
-- 2. The General contractor writes supplier prices (price_event) and labor-rate custom prices (LAB-1, LAB-3, LAB-5), never a customer
--    rate. Sales write no customer-rate custom_rate row (as A18 has it), and a labor one only with the cost grant; a Project manager writes PRC-1 and PRC-2
--    directly, and labor lines with the cost grant. Crew write nothing. Products and the standing price stay as they were.

-- Whether the acting member sees the customer base rates. Only an active General contractor or Crew member is held back; no acting
-- member (a link session, a migration) is not a role limit and passes, as in 051.
create function can_read_customer_rates(p_company uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$
    select case
      when is_active_member(p_company, array['crew']::member_role[]) then false
      when is_active_member(p_company, array['general_contractor']::member_role[]) then coalesce((
        select coalesce(
                 (select mp.level <> 'removed' from member_permission mp
                   where mp.company_id = p_company and mp.membership_id = m.id and mp.area = 'amounts' order by mp.seq desc limit 1),
                 (select rp.level in ('read', 'full') from role_permission rp
                   where rp.company_id = p_company and rp.role = 'general_contractor' and rp.area = 'amounts' order by rp.seq desc limit 1),
                 false)
          from membership m where m.company_id = p_company and m.user_id = app_user_id() and m.revoked_at is null), false)
      else true end
  $$;

-- Whether the acting member sees supplier prices (cost.read).
create function can_read_supplier_prices(p_company uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$
    select case
      when is_active_member(p_company, array['crew']::member_role[]) then false
      when is_active_member(p_company, array['estimator', 'project_manager']::member_role[]) then exists (
        select 1 from membership m where m.company_id = p_company and m.user_id = app_user_id() and m.revoked_at is null and m.internal_cost_grant)
      else true end
  $$;
grant execute on function can_read_customer_rates(uuid), can_read_supplier_prices(uuid) to rooftec_app;

create view custom_rate_visible as
  select r.seq, r.id, r.company_id, r.constant_id, r.value_before, r.value_after, r.source, r.price_import_id, r.created_by, r.created_at
    from custom_rate r
   where r.company_id = (select app_company_id())
     and not is_active_member(r.company_id, array['crew']::member_role[])
     and (r.constant_id not like 'PRC-%' or can_read_customer_rates(r.company_id));

create view standing_price_visible as
  select s.seq, s.id, s.company_id, s.label, s.amount_cents, s.note, s.created_by, s.created_at
    from standing_price s
   where s.company_id = (select app_company_id())
     and (app_user_id() is null or is_active_member(s.company_id, array['owner_admin']::member_role[]));  -- no acting member: not a role limit (the restore check counts rows this way)

create view price_event_visible with (security_invoker = true) as
  select e.seq, e.id, e.company_id, e.product_id, e.kind,
         case when can_read_supplier_prices(e.company_id) then e.price_cents end as price_cents,
         case when can_read_supplier_prices(e.company_id) then e.source end as source,
         e.observed_at, e.store_label, e.store_ref,
         case when can_read_supplier_prices(e.company_id) then e.reason end as reason,
         e.outcome, e.price_import_id, e.entered_by, e.entered_at
    from price_event e
   where e.company_id = (select app_company_id())
     and not is_active_member(e.company_id, array['crew']::member_role[]);

grant select on custom_rate_visible, standing_price_visible, price_event_visible to rooftec_app;
revoke select on custom_rate, standing_price from rooftec_app;

-- The standing price: the Owner or an Admin only to read as well; the guard (054) already limits the write.
-- (The base table is not readable by request SQL; the view above is the Owner/Admin-only read.)

-- ---------- custom_rate writes ----------
create or replace function custom_rate_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if new.constant_id in ('LAB-2', 'LAB-4') and not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin sets LAB-2 or LAB-4' using errcode = 'insufficient_privilege';
    end if;
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      if new.constant_id like 'PRC-%' then
        if is_active_member(new.company_id, array['estimator']::member_role[]) then
          raise exception 'Sales do not change the company rates; the Owner, an Admin or a Project manager do' using errcode = 'insufficient_privilege';
        elsif not is_active_member(new.company_id, array['project_manager']::member_role[]) then
          raise exception 'only an active Owner/Admin or Project manager sets a customer base rate' using errcode = 'insufficient_privilege';
        end if;
      elsif not (is_active_member(new.company_id, array['general_contractor']::member_role[])
                 or exists (select 1 from membership m where m.company_id = new.company_id and m.user_id = app_user_id() and m.revoked_at is null
                              and m.role in ('estimator', 'project_manager') and m.internal_cost_grant)) then
        raise exception 'your role does not set a labor rate' using errcode = 'insufficient_privilege';
      end if;
    end if;
  end if;
  new.created_by := coalesce(app_user_id(), new.created_by);
  new.created_at := now();
  return new;
end
$$;

-- ---------- supplier prices: the General contractor joins ----------
create or replace function price_event_guard() returns trigger
  language plpgsql
  set search_path = public, pg_temp
  as $$
begin
  if new.entered_at > now() + interval '5 minutes' then
    raise exception 'a price event cannot be entered later than the database clock'
      using errcode = 'check_violation';
  end if;
  if new.kind <> 'refresh_attempt'
     and not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE')
     and not is_active_member(new.company_id, array['owner_admin', 'general_contractor']::member_role[])
     and not exists (select 1 from membership m where m.company_id = new.company_id and m.user_id = app_user_id() and m.revoked_at is null
                       and m.role in ('estimator', 'project_manager') and m.internal_cost_grant) then
    raise exception 'only an active Owner/Admin or General contractor, or Sales or a Project manager with "Sees internal costs", writes a supplier price' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
