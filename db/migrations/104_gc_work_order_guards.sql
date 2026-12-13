-- 104: A36a E2. The General contractor decides his own work order (docs/plan/rooftec-app-plan.md:288, "accept or decline his own").
--
-- The two database guards that stood behind the route were written for Crew alone:
--   * crew_member_guard (028, 037): a crew record links only to an active Crew login. It now links to an active Crew or General contractor login.
--   * work_order_acceptance_guard (029): a decision for oneself needs the Crew role and a crew_assignment on the job. A General contractor
--     now decides for himself on a job the count rule lets him write: one General contractor in the company, or the job assigned to him
--     (the same rule as gc_job_scope_guard, 042). Crew is unchanged, and so is the Owner or Admin deciding on behalf.
-- Notice kinds (work_order_published, readiness_signed) live in server/notifications.ts: notification.kind is free text (061), so no table changes.

do $$
declare
  def text;
  patched text;
begin
  def := pg_get_functiondef('crew_member_guard()'::regprocedure);
  patched := replace(def, 'and m.role = ''crew'' and m.revoked_at is null', 'and m.role in (''crew'', ''general_contractor'') and m.revoked_at is null');
  patched := replace(patched, 'a crew member links only to an active Crew login of the same company', 'a crew member links only to an active Crew or General contractor login of the same company');
  if patched = def then raise exception '104: crew_member_guard did not match'; end if;
  execute patched;

  def := pg_get_functiondef('work_order_acceptance_guard()'::regprocedure);
  patched := replace(def, 'elsif not is_active_member(new.company_id, array[''crew'']::member_role[]) then', 'elsif not is_active_member(new.company_id, array[''crew'', ''general_contractor'']::member_role[]) then');
  patched := replace(patched, 'only an active Crew login decides for itself', 'only an active Crew or General contractor login decides for itself');
  patched := replace(patched,
    E'or not exists (select 1 from crew_assignment a where a.company_id = new.company_id and a.project_id = v.project_id\n                      and a.user_id = app_user_id() and a.ended_at is null) then',
    E'or not (case when gc_member(new.company_id) is not null\n                      then (select count(*) from membership g where g.company_id = new.company_id and g.role = ''general_contractor'' and g.revoked_at is null) < 2\n                           or gc_assigned_member(new.company_id, v.project_id)\n                      else exists (select 1 from crew_assignment a where a.company_id = new.company_id and a.project_id = v.project_id\n                                   and a.user_id = app_user_id() and a.ended_at is null) end) then');
  if patched = def or position('gc_assigned_member' in patched) = 0 or position('''crew'', ''general_contractor''' in patched) = 0 then raise exception '104: work_order_acceptance_guard did not match'; end if;
  execute patched;
end
$$;
