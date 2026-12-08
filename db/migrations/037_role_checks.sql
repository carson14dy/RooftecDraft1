-- 037: the role rules in the database (A14; plan 1.4a, 1.4b). Second layer behind authorize(): the API and the database say the same.
--
-- 1. Grants: the three named grants (authorized PM, sees internal costs, may confirm roof history) go only to the roles that can hold
--    them. Crew and the Owner/Admin hold none (the Owner/Admin has every right; Crew sees no price, FX02).
-- 2. The Owner marker and the role rules: nobody changes the Owner's own role or removes the Owner; only the Owner makes or removes an
--    Admin; the first Owner/Admin of a company is its Owner.
-- 3. The guards that name roles are rewritten in place, from their own current definition, one replacement at a time. Each
--    replacement must match exactly the number of places it names, or this migration stops:
--    * the General contractor joins the writers of materials, costs, schedule, work orders, the permit (not "No permit needed"),
--      the site review, the punch list, closeout checks, physical completion, warranty facts and callbacks, and of one crew
--      record's rate override (never pay-to or terms);
--    * the Project manager approves and returns a quote version (not a change-order version), prepares a quote version, records a
--      change order's draft and canvassing, signs readiness, and hands over an approved quote or agreement as Sales may;
--    * Sales hand over an approved quote or agreement: a delivery of purpose quote or agreement, version approved, nothing else.
--    Money stays with the Owner or an Admin: payments, invoices, credit memos, the order-hold override, change-order approval,
--    voiding a version, an agreement's execution and cancellation, and closing a job are not touched.

-- ---------- 1. grants ----------
alter table membership drop constraint readiness_grant_estimator_only;
alter table membership drop constraint internal_cost_grant_estimator_only;
alter table membership drop constraint history_confirm_grant_estimator_only;
alter table membership
  add constraint readiness_grant_roles check (not readiness_grant or role in ('estimator', 'general_contractor')),
  add constraint internal_cost_grant_roles check (not internal_cost_grant or role in ('estimator', 'project_manager')),
  add constraint history_confirm_grant_roles check (not history_confirm_grant or role in ('estimator', 'project_manager', 'general_contractor'));

-- ---------- 2. the Owner marker and the role rules ----------
-- A company's first Owner/Admin is its Owner (bootstrap, add_company and the tests' seeds all insert a membership).
create function membership_owner_marker() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if new.role = 'owner_admin' and new.revoked_at is null and not new.is_owner
     and not exists (select 1 from membership m where m.company_id = new.company_id and m.is_owner and m.revoked_at is null) then
    new.is_owner := true;
  end if;
  return new;
end
$$;
create trigger membership_owner_marker before insert on membership for each row execute function membership_owner_marker();

-- Request SQL only (the owner's own sessions, such as bootstrap, are not checked, as membership_guard).
create function membership_role_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  actor_is_owner boolean;
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  actor_is_owner := app_user_id() is not null and exists (
    select 1 from membership m where m.company_id = new.company_id and m.user_id = app_user_id() and m.revoked_at is null and m.is_owner);
  if tg_op = 'INSERT' then
    if new.is_owner then
      raise exception 'the Owner is the first Owner/Admin of the company' using errcode = 'insufficient_privilege';
    end if;
    if new.role = 'owner_admin' and not actor_is_owner then
      raise exception 'only the Owner makes an Admin' using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;
  if new.is_owner is distinct from old.is_owner or new.company_id is distinct from old.company_id or new.user_id is distinct from old.user_id then
    raise exception 'the Owner marker, the company and the person of a membership never change' using errcode = 'insufficient_privilege';
  end if;
  if old.is_owner and (new.role is distinct from old.role or new.revoked_at is distinct from old.revoked_at) then
    raise exception 'nobody changes the Owner''s own role or removes the Owner' using errcode = 'insufficient_privilege';
  end if;
  if (old.role = 'owner_admin' or new.role = 'owner_admin') and not actor_is_owner
     and (new.role is distinct from old.role or (old.revoked_at is null and new.revoked_at is not null)) then
    raise exception 'only the Owner makes or removes an Admin' using errcode = 'insufficient_privilege';
  end if;
  -- A removed Admin comes back only by the Owner's hand (A14 review round 1, fix 2): un-removing is making an Admin again.
  if (old.role = 'owner_admin' or new.role = 'owner_admin') and not actor_is_owner and old.revoked_at is not null and new.revoked_at is null then
    raise exception 'only the Owner restores a removed Admin' using errcode = 'insufficient_privilege';
  end if;
  -- Nor is a removed Admin's removal date rewritten by anyone but the Owner (round 2 note: history only, but it stays as it was).
  if old.role = 'owner_admin' and old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at and not actor_is_owner then
    raise exception 'only the Owner changes a removed Admin''s record' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger membership_role_guard before insert or update on membership for each row execute function membership_role_guard();

-- ---------- 3. in-place rewrites ----------
create function a14_re(p text) returns text language sql immutable
  as $$ select regexp_replace(p, '([.^$*+?()\[\]{}|\\])', '\\\1', 'g') $$;

-- Replaces a regular expression in a function's current definition and requires exactly p_expected matches.
create function a14_sub(p_fn regprocedure, p_pattern text, p_repl text, p_expected integer default 1) returns void
  language plpgsql
  as $$
declare
  def text := pg_get_functiondef(p_fn);
  n integer := regexp_count(def, p_pattern);
begin
  if n <> p_expected then
    raise exception 'a14_sub: % matches % place(s), expected %: %', p_fn, n, p_expected, p_pattern;
  end if;
  execute regexp_replace(def, p_pattern, p_repl, 'g');
end
$$;

-- Widens the role list that guards one message: the condition just before "raise exception '<message>'".
create function a14_widen(p_fn regprocedure, p_message text, p_new_message text, p_roles text) returns void
  language plpgsql
  as $$
begin
  perform a14_sub(
    p_fn,
    'array\[''owner_admin''\]::member_role\[\]\) then(\s+)raise exception ''' || a14_re(p_message),
    'array[' || p_roles || ']::member_role[]) then\1raise exception ''' || p_new_message);
end
$$;

-- The General contractor writes Materials, costs, schedule, work orders, the permit, the site review and closeout work.
select a14_widen('supplier_guard()', 'only an active Owner/Admin changes suppliers', 'only an active Owner/Admin or General contractor changes suppliers', '''owner_admin'', ''general_contractor''');
select a14_widen('material_order_guard()', 'only an active Owner/Admin writes material orders', 'only an active Owner/Admin or General contractor writes material orders', '''owner_admin'', ''general_contractor''');
select a14_widen('material_order_line_guard()', 'only an active Owner/Admin writes material order lines', 'only an active Owner/Admin or General contractor writes material order lines', '''owner_admin'', ''general_contractor''');
select a14_widen('material_event_guard()', 'only an active Owner/Admin records material events', 'only an active Owner/Admin or General contractor records material events', '''owner_admin'', ''general_contractor''');
select a14_widen('supplier_cost_event_guard()', 'only an active Owner/Admin records supplier costs', 'only an active Owner/Admin or General contractor records supplier costs', '''owner_admin'', ''general_contractor''');
select a14_widen('cost_entry_guard()', 'only an active Owner/Admin records costs', 'only an active Owner/Admin or General contractor records costs', '''owner_admin'', ''general_contractor''');
select a14_widen('schedule_entry_guard()', 'only an active Owner/Admin keeps the schedule', 'only an active Owner/Admin or General contractor keeps the schedule', '''owner_admin'', ''general_contractor''');
select a14_widen('work_order_version_guard()', 'only an active Owner/Admin writes a work order', 'only an active Owner/Admin or General contractor writes a work order', '''owner_admin'', ''general_contractor''');
-- The permit: "No permit needed" stays with the Owner or an Admin (its own check, below the first, is not touched).
select a14_widen('permit_guard()', 'only an active Owner/Admin records a permit', 'only an active Owner/Admin or General contractor records a permit', '''owner_admin'', ''general_contractor''');
select a14_widen('punch_item_guard()', 'only an active Owner/Admin keeps the punch list', 'only an active Owner/Admin or General contractor keeps the punch list', '''owner_admin'', ''general_contractor''');
select a14_widen('closeout_check_guard()', 'only an active Owner/Admin records a closeout check', 'only an active Owner/Admin or General contractor records a closeout check', '''owner_admin'', ''general_contractor''');
select a14_widen('warranty_record_guard()', 'only an active Owner/Admin records warranty facts', 'only an active Owner/Admin or General contractor records warranty facts', '''owner_admin'', ''general_contractor''');
select a14_widen('project_callback_guard()', 'only an active Owner/Admin opens a callback', 'only an active Owner/Admin or General contractor opens a callback', '''owner_admin'', ''general_contractor''');
-- Completion: the General contractor records physical completion only; paperwork and closing stay with the Owner or an Admin.
select a14_sub('completion_record_guard()',
  'if not is_active_member\(new\.company_id, array\[''owner_admin''\]::member_role\[\]\) then(\s+)raise exception ''only an active Owner/Admin records completion''',
  'if not is_active_member(new.company_id, array[''owner_admin'']::member_role[]) and not (new.kind = ''physical'' and is_active_member(new.company_id, array[''general_contractor'']::member_role[])) then\1raise exception ''only an active Owner/Admin records completion; a General contractor records physical completion only''');
-- One crew record: the General contractor changes its rate override and nothing else (pay-to and terms stay with the Owner or an Admin).
select a14_sub('crew_member_guard()',
  'if not is_active_member\(new\.company_id, array\[''owner_admin''\]::member_role\[\]\) then(\s+)raise exception ''only an active Owner/Admin keeps the crew roster''',
  'if not is_active_member(new.company_id, array[''owner_admin'']::member_role[])
     and not (tg_op = ''UPDATE'' and is_active_member(new.company_id, array[''general_contractor'']::member_role[])
              and (to_jsonb(new) - array[''rate_override_cents'', ''revision'', ''updated_at'']) is not distinct from (to_jsonb(old) - array[''rate_override_cents'', ''revision'', ''updated_at''])) then\1raise exception ''only an active Owner/Admin keeps the crew roster; a General contractor changes a rate override only''');
-- The site review: the readiness signers and the General contractor.
select a14_sub('site_review_guard()',
  'if not readiness_signer\(new\.company_id\) then(\s+)raise exception ''only an active Owner/Admin or an Estimator with the readiness grant records a site review''',
  'if not (readiness_signer(new.company_id) or is_active_member(new.company_id, array[''general_contractor'']::member_role[])) then\1raise exception ''only an active Owner/Admin, Project manager, General contractor or a member with the readiness grant records a site review''');

-- Readiness: the Owner/Admin and the Project manager (the authorized PM by role), and a member the Owner or an Admin gave the grant.
-- The General contractor signs a job assigned to him once A15 records assignments; until then only with the grant.
select a14_sub('readiness_signer(uuid)',
  'm\.role = ''owner_admin'' or \(m\.role = ''estimator'' and m\.readiness_grant\)',
  'm.role in (''owner_admin'', ''project_manager'') or (m.role in (''estimator'', ''general_contractor'') and m.readiness_grant)');

-- The Project manager prepares a quote version and a change-order draft as Sales do, and approves or returns a quote version.
-- A change-order version (amends_id set) is approved, returned and voided by the Owner or an Admin only.
select a14_sub('estimate_version_guard()',
  'array\[''owner_admin'', ''estimator''\]::member_role\[\]\) then(\s+)raise exception ''only an active Owner/Admin or Estimator prepares a quote version''',
  'array[''owner_admin'', ''estimator'', ''project_manager'']::member_role[]) then\1raise exception ''only an active Owner/Admin, Project manager or Estimator prepares a quote version''');
select a14_sub('estimate_version_guard()', 'm\.role = ''estimator'' and m\.internal_cost_grant', 'm.role in (''estimator'', ''project_manager'') and m.internal_cost_grant');
select a14_sub('estimate_version_guard()',
  'if not is_active_member\(old\.company_id, array\[''owner_admin''\]::member_role\[\]\) then(\s+)raise exception ''only an active Owner/Admin approves a quote version \(Dec\. 15\)''',
  'if not is_active_member(old.company_id, (case when old.amends_id is null then array[''owner_admin'', ''project_manager''] else array[''owner_admin''] end)::member_role[]) then\1raise exception ''only an active Owner, Admin or Project manager approves a quote version; a change-order version is approved by the Owner or an Admin''');
select a14_sub('estimate_version_guard()',
  'if not is_active_member\(old\.company_id, array\[''owner_admin''\]::member_role\[\]\) then(\s+)raise exception ''only an active Owner/Admin returns or voids a quote version, or records its decline''',
  'if not is_active_member(old.company_id, (case when new.state = ''returned'' and old.amends_id is null then array[''owner_admin'', ''project_manager''] else array[''owner_admin''] end)::member_role[]) then\1raise exception ''only an active Owner, Admin or Project manager returns a quote version; only the Owner or an Admin voids a version, returns a change order or records a decline''');
select a14_sub('estimate_option_guard()',
  'array\[''owner_admin'', ''estimator''\]::member_role\[\]\) then(\s+)raise exception ''only an active Owner/Admin or Estimator adds a quote option''',
  'array[''owner_admin'', ''estimator'', ''project_manager'']::member_role[]) then\1raise exception ''only an active Owner/Admin, Project manager or Estimator adds a quote option''');
-- The customer document is rendered in the approving transaction: by whoever approves the version. A change order's document is the
-- Owner's or an Admin's alone, as its approval is.
select a14_sub('estimate_document_guard()',
  'if not is_active_member\(new\.company_id, array\[''owner_admin''\]::member_role\[\]\) then(\s+)raise exception ''only an active Owner/Admin renders the customer document, at approval''',
  'if not is_active_member(new.company_id, array[''owner_admin'']::member_role[])
     and not (new.kind = ''customer_quote'' and is_active_member(new.company_id, array[''project_manager'']::member_role[])) then\1raise exception ''only an active Owner, Admin or Project manager renders the customer document of a quote, at approval; only the Owner or an Admin renders a change order document''');
select a14_sub('change_order_guard()',
  'array\[''owner_admin'', ''estimator''\]::member_role\[\]\) then(\s+)raise exception ''only an active Owner/Admin or Estimator records a change order''',
  'array[''owner_admin'', ''estimator'', ''project_manager'']::member_role[]) then\1raise exception ''only an active Owner/Admin, Project manager or Estimator records a change order''');

-- Canvassing: the Project manager does what Sales do (the design table: Maps and Canvass, "do").
select a14_sub('canvasser_licence_guard()', 'm\.role in \(''owner_admin'', ''estimator''\)', 'm.role in (''owner_admin'', ''estimator'', ''project_manager'')');
select a14_sub('canvass_event_guard()', 'm\.role in \(''owner_admin'', ''estimator''\)', 'm.role in (''owner_admin'', ''estimator'', ''project_manager'')');
select a14_sub('canvass_event_guard()', 'array\[''owner_admin'', ''estimator''\]::member_role\[\]', 'array[''owner_admin'', ''estimator'', ''project_manager'']::member_role[]');
select a14_sub('territory_guard()', 'm\.role in \(''owner_admin'', ''estimator''\)', 'm.role in (''owner_admin'', ''estimator'', ''project_manager'')');

-- Hand-over: Sales and the Project manager queue a delivery of an approved quote or agreement and of nothing else. The version
-- must be approved (not issued or accepted); the Owner or an Admin keeps every other delivery and every later step.
select a14_sub('delivery_guard()',
  'if not is_active_member\(new\.company_id, array\[''owner_admin''\]::member_role\[\]\) then(\s+)raise exception ''only an active Owner/Admin queues a delivery''',
  'if not is_active_member(new.company_id, array[''owner_admin'']::member_role[])
       and not (is_active_member(new.company_id, array[''estimator'', ''project_manager'']::member_role[]) and new.purpose in (''quote'', ''agreement'')) then\1raise exception ''only an active Owner/Admin queues a delivery; Sales and a Project manager hand over an approved quote or agreement''');
-- A quote goes only while its version is approved. An agreement's hand-over reads the agreement's own state instead (the agreement is
-- prepared and approved by the Owner or an Admin, then handed over for signing; the quote version is normally issued or accepted by then):
-- the guard's later check, "the agreement is no longer sent for signing" unless it is approved, holds it for everyone.
select a14_sub('delivery_guard()',
  'if ver\.state not in \(''approved'', ''issued'', ''accepted''\) then',
  'if ver.state not in (''approved'', ''issued'', ''accepted'')
       or (ver.state <> ''approved'' and new.purpose = ''quote'' and not is_active_member(new.company_id, array[''owner_admin'']::member_role[])) then');

-- Supplier prices (plan 1.4c rule 3: you change only a price your role can see; A14 review round 1, fix 1). A price or a stale or
-- unavailable flag is written by the Owner or an Admin, or by Sales or a Project manager who holds "Sees internal costs". The
-- General contractor's own supplier prices wait for A43. The route asks for the same (pricebook.manage and cost.read).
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
     and not is_active_member(new.company_id, array['owner_admin']::member_role[])
     and not exists (select 1 from membership m where m.company_id = new.company_id and m.user_id = app_user_id() and m.revoked_at is null
                       and m.role in ('estimator', 'project_manager') and m.internal_cost_grant) then
    raise exception 'only an active Owner/Admin, or Sales or a Project manager with "Sees internal costs", writes a supplier price' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;

-- Products (A14 review round 2, fix 2). 008's product_guard checks shape only. A product is added or changed by the Owner or an Admin, or
-- by Sales or a Project manager who holds "Sees internal costs": the same people who write a supplier price. The General contractor and
-- Crew never. The table's owner (migrations, tests' setup) is outside the rule, as in price_event_guard.
create function product_role_guard() returns trigger
  language plpgsql
  set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE')
     and not is_active_member(new.company_id, array['owner_admin']::member_role[])
     and not exists (select 1 from membership m where m.company_id = new.company_id and m.user_id = app_user_id() and m.revoked_at is null
                       and m.role in ('estimator', 'project_manager') and m.internal_cost_grant) then
    raise exception 'only an active Owner/Admin, or Sales or a Project manager with "Sees internal costs", adds or changes a product' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger product_role_guard before insert or update on product for each row execute function product_role_guard();

drop function a14_widen(regprocedure, text, text, text);
drop function a14_sub(regprocedure, text, text, integer);
drop function a14_re(text);
