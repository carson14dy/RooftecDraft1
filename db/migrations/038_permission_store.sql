-- 038: the permission store (A14; plan 1.4a). "The Owner or an Admin can always change a person's role, change what a role may do, and
-- add a permission for one person." Two append-only tables with their history; a change is a new row, never an edit:
--   role_permission   what the Owner or an Admin stored for a whole role on one area (none, read or full);
--   member_permission what the Owner or an Admin added for one person on one area (read or full), or removed ('removed').
-- The current value is the newest row (seq) for the role and area, or for the person and area. The server reads both with the
-- membership on every request, so a change applies at that person's next action (FX02).
--
-- The database refuses what the fixed locks forbid: permission_cell_ok() holds the same list as STORE_RULES in
-- packages/domain/src/access.ts (tests/unit/access.test.ts compares them over every role, area and level). An area behind a lock is not
-- in the list; payments, customer amounts and margin open to Read at most; the City's owner names never reach the General contractor
-- or Crew; Crew and the Owner/Admin take no stored change. Only an active Owner/Admin writes either table (the owner's own sessions are
-- not request SQL, as membership_guard).

-- Columns: area, the roles the area takes at all, the roles it may open to Full (the others stop at Read), the highest level
-- the area takes. The database guards behind an area's full actions name the Full roles and no others, so the store never claims a right
-- the database refuses (A14 review round 1, fix 3). The pricebook's Full is never role-wide: Sales and the Project manager hold it for one
-- person with "Sees internal costs" (member_permission_guard checks the grant; price_event_guard, migration 037, is the floor).
create function permission_cell_ok(p_role member_role, p_area text, p_level text) returns boolean
  language sql immutable set search_path = public, pg_temp
  as $$
    select p_level in ('none', 'read', 'full') and exists (
      select 1
        from (values
          ('dashboard', 'project_manager,estimator,general_contractor', 'project_manager,estimator,general_contractor', 'full'),
          ('pipeline', 'project_manager,estimator,general_contractor', 'project_manager,estimator,general_contractor', 'full'),
          ('leads', 'project_manager,estimator,general_contractor', 'project_manager,estimator,general_contractor', 'full'),
          ('maps', 'project_manager,estimator,general_contractor', 'project_manager,estimator,general_contractor', 'full'),
          ('canvass', 'project_manager,estimator,general_contractor', 'project_manager,estimator', 'full'),
          ('measure', 'project_manager,estimator,general_contractor', 'project_manager,estimator,general_contractor', 'full'),
          ('quote', 'project_manager,estimator,general_contractor', 'project_manager,estimator', 'full'),
          ('cost', 'project_manager,estimator,general_contractor', 'general_contractor', 'full'),
          ('margin', 'project_manager,estimator,general_contractor', '', 'read'),
          ('amounts', 'project_manager,estimator,general_contractor', '', 'read'),
          ('agreement', 'project_manager,estimator,general_contractor', '', 'read'),
          ('payments', 'project_manager,estimator,general_contractor', '', 'read'),
          ('materials', 'project_manager,estimator,general_contractor', 'general_contractor', 'full'),
          ('production', 'project_manager,estimator,general_contractor', 'general_contractor', 'full'),
          ('closeout', 'project_manager,estimator,general_contractor', 'general_contractor', 'full'),
          ('pricebook', 'project_manager,estimator,general_contractor', '', 'full'),
          ('tools', 'project_manager,estimator,general_contractor', 'project_manager,estimator,general_contractor', 'full'),
          ('teamhub', 'project_manager,estimator,general_contractor', 'project_manager,estimator,general_contractor', 'full'),
          ('index', 'project_manager,estimator,general_contractor', 'project_manager,estimator,general_contractor', 'full'),
          ('reports', 'project_manager,estimator,general_contractor', '', 'read'),
          ('customers', 'project_manager,estimator,general_contractor', 'project_manager,estimator,general_contractor', 'full'),
          ('website', 'project_manager,estimator,general_contractor', 'project_manager,estimator,general_contractor', 'full'),
          ('companies', 'project_manager,estimator,general_contractor', 'project_manager,estimator,general_contractor', 'full'),
          ('paymentSchedule', 'project_manager,estimator,general_contractor', '', 'read'),
          ('cityPermitFacts', 'project_manager,estimator,general_contractor', '', 'read'),
          ('cityOwnerNames', 'project_manager,estimator', '', 'read'),
          ('permitRecord', 'project_manager,estimator,general_contractor', 'general_contractor', 'full')
        ) r (area, roles, full_roles, max_level)
       where r.area = p_area and p_role::text = any (string_to_array(r.roles, ','))
         and (p_level = 'none' or p_level = 'read' or p_role::text = any (string_to_array(r.full_roles, ','))))
  $$;
grant execute on function permission_cell_ok(member_role, text, text) to rooftec_app;

-- ---------- role_permission ----------
create table role_permission (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  role member_role not null,
  area text not null check (length(area) between 1 and 40),
  level text not null check (level in ('none', 'read', 'full')),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id)
);
create index role_permission_head on role_permission (company_id, role, area, seq desc);

-- ---------- member_permission ----------
create table member_permission (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  membership_id uuid not null,
  area text not null check (length(area) between 1 and 40),
  level text not null check (level in ('read', 'full', 'removed')),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, membership_id) references membership (company_id, id)
);
create index member_permission_head on member_permission (company_id, membership_id, area, seq desc);

create function role_permission_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin changes what a role may do' using errcode = 'insufficient_privilege';
    end if;
    if not permission_cell_ok(new.role, new.area, new.level) then
      raise exception 'a fixed lock, or the limit of this area, refuses this permission for this role' using errcode = 'insufficient_privilege';
    end if;
  end if;
  new.created_by := coalesce(app_user_id(), new.created_by);
  new.created_at := now();
  return new;
end
$$;

create function member_permission_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  m_role member_role;
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin adds a permission for one person' using errcode = 'insufficient_privilege';
    end if;
    select m.role into m_role from membership m where m.company_id = new.company_id and m.id = new.membership_id and m.revoked_at is null;
    if m_role is null then
      raise exception 'a permission is added for an active member of the company' using errcode = 'check_violation';
    end if;
    if new.level <> 'removed' and not permission_cell_ok(m_role, new.area, new.level) then
      -- The one exception: the pricebook's Full, for Sales or a Project manager who holds "Sees internal costs" (plan 1.4c rule 3).
      if not (new.area = 'pricebook' and new.level = 'full' and m_role in ('estimator', 'project_manager') and exists (
               select 1 from membership g where g.company_id = new.company_id and g.id = new.membership_id and g.internal_cost_grant)) then
        raise exception 'a fixed lock, or the limit of this area, refuses this permission for this person' using errcode = 'insufficient_privilege';
      end if;
    end if;
  end if;
  new.created_by := coalesce(app_user_id(), new.created_by);
  new.created_at := now();
  return new;
end
$$;

do $$
declare t text;
begin
  foreach t in array array['role_permission', 'member_permission'] loop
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
revoke all on function role_permission_guard(), member_permission_guard() from public;
