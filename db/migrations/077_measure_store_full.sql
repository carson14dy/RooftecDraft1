-- 077: the store never opens Full on Measure to the General contractor (A30 review; plan row docs/plan/rooftec-app-plan.md:283, 2026-12-10).
-- The General contractor "may not change a measurement or a finding": the database guards behind measurement.write and inspection.record
-- name the Owner/Admin, Sales and the Project manager, so a stored Full for him would claim a right the database refuses
-- (docs/spec/permissions.md:95). permission_cell_ok() is redefined as migration 038 wrote it, with only the measure row's Full roles changed
-- to project_manager,estimator. STORE_RULES.measure in packages/domain/src/access.ts holds the same list.

create or replace function permission_cell_ok(p_role member_role, p_area text, p_level text) returns boolean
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
          ('measure', 'project_manager,estimator,general_contractor', 'project_manager,estimator', 'full'),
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

-- A Full on Measure the store already holds for the General contractor is withdrawn the way the store records every change: a new row, level
-- 'read', for each company whose latest row for (general_contractor, measure) is 'full' (role_permission is append-only; the head per
-- (company, role, area) is the row with the highest seq). The new row keeps the author of the row it replaces; the audit trigger records it.
insert into role_permission (company_id, role, area, level, created_by)
select h.company_id, h.role, h.area, 'read', h.created_by
  from (select distinct on (company_id) company_id, role, area, level, created_by
          from role_permission
         where role = 'general_contractor' and area = 'measure'
         order by company_id, seq desc) h
 where h.level = 'full';
