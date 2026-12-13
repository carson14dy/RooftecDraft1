-- 106: a callback made by the assigned General contractor is assigned to him (A37 follow-up; plan 1726).
--
-- A callback is a new Project, so nobody is assigned to it yet. With two or more General contractors, 042's gc_job_scope_guard refuses the
-- callback's first child row (project_stage_status: the new job has no assignment) with not_assigned, and the write rolls back.
-- The General contractor assigned to the original job records the physical completion and makes the callback (plan 1726), so the
-- callback carries the original's assignment: a trigger on project, run as the table owner because assigning is otherwise the Owner's, an
-- Admin's or a Project manager's. The trigger assigns a callback to the General contractor who makes it whenever he holds the source job's
-- open assignment, also in a company with one General contractor (a behaviour change: there a callback used to stay unassigned). Every other
-- maker (Owner, Admin, Project manager) and a General contractor without that assignment are unchanged: no assignment row. Nothing else changes.

create function callback_gc_assignment() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  mid uuid;
begin
  if new.callback_of_project_id is null then
    return new;
  end if;
  mid := gc_member(new.company_id);
  if mid is null or not gc_assigned_member(new.company_id, new.callback_of_project_id) then
    return new;
  end if;
  insert into project_gc_assignment (company_id, project_id, membership_id, assigned_by)
  values (new.company_id, new.id, mid, app_user_id());
  return new;
end
$$;
revoke all on function callback_gc_assignment() from public;
create trigger a37_callback_gc_assignment after insert on project for each row execute function callback_gc_assignment();
