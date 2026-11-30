-- 036: the two new role values and the Owner marker (A14; plan 1.4a, 1.4b).
--
-- * member_role gains 'project_manager' and 'general_contractor'. The stored value 'estimator' is Sales (the plan: "the role the
--   recorded file calls Estimator"), and 'owner_admin' stays the one recorded Owner/Admin role (the rule of 2026-11-06). The role
--   values are five: owner_admin, project_manager, estimator (Sales), general_contractor and crew.
-- * membership.is_owner marks which Owner/Admin member is the Owner. An Admin is an owner_admin member with no marker. Only the
--   Owner makes or removes an Admin, and nobody changes the Owner's own role (migration 037 enforces both).
-- A new enum value cannot be used in the transaction that adds it, so this file only adds the values and the marker; 037 and 038
-- use them.

alter type member_role add value if not exists 'project_manager';
alter type member_role add value if not exists 'general_contractor';

alter table membership add column is_owner boolean not null default false;

-- Every company that exists now: its oldest live Owner/Admin is the Owner (the audit trail records the marker with no acting person).
update membership m set is_owner = true
 where m.role = 'owner_admin' and m.revoked_at is null
   and m.id = (select o.id from membership o
                where o.company_id = m.company_id and o.role = 'owner_admin' and o.revoked_at is null
                order by o.created_at, o.id limit 1);

alter table membership add constraint membership_owner_is_owner_admin check (not is_owner or role = 'owner_admin');
create unique index membership_one_live_owner on membership (company_id) where is_owner and revoked_at is null;
