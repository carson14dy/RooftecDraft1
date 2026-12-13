-- 106: a callback passes the General contractor's job scope at creation, without assigning him (A37 follow-up; plan 1726).
--
-- A callback is a new Project, so nobody is assigned to it yet. With two or more General contractors, 042's gc_job_scope_guard refuses the
-- callback's first child row (project_stage_status: the new job has no assignment) with not_assigned, and the write rolls back.
-- Carson's rule stands (2026-11-16, job.assign): a job is assigned to a General contractor only by the Owner, an Admin or a Project manager.
-- So the callback is made and stays unassigned; the guard lets the creating General contractor write on it only while the callback is
-- being created: the project is a callback, its row was written by the current transaction (xmin = this transaction's id), and he holds the
-- open assignment on its source job in the same company. After that transaction every write of his on the callback is refused
-- (two or more General contractors) until someone assigns him. No assignment row is written and no SECURITY DEFINER function is added.
-- The row is "the current transaction's" by xmin: a creation inside a savepoint carries the sub-transaction's id and is refused (the safe side).
-- Every other check of the guard is 042's, unchanged: the function is redefined from its current definition with one added exit.

create or replace function gc_job_scope_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  mid uuid;
  j jsonb;
  p uuid;
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  mid := gc_member(new.company_id);
  if mid is null then
    return new;
  end if;
  j := to_jsonb(new);
  p := coalesce(
    -- On project itself: an update is that job; an insert is a callback of its source job.
    case when tg_table_name = 'project' then (case when tg_op = 'UPDATE' then new.id else nullif(j ->> 'callback_of_project_id', '')::uuid end) end,
    nullif(j ->> 'project_id', '')::uuid,
    (select o.project_id from material_order o where o.company_id = new.company_id and o.id = nullif(j ->> 'order_id', '')::uuid),
    (select o.project_id from material_order_line l join material_order o on o.company_id = l.company_id and o.id = l.order_id
      where l.company_id = new.company_id and l.id = nullif(j ->> 'line_id', '')::uuid));
  if p is null then
    return new;
  end if;
  if (select count(*) from membership g where g.company_id = new.company_id and g.role = 'general_contractor' and g.revoked_at is null) < 2 then
    return new;
  end if;
  if not gc_assigned_member(new.company_id, p) then
    -- A callback being created in this transaction, by the General contractor assigned to its source job: he writes its first rows.
    if exists (select 1 from project q
                where q.company_id = new.company_id and q.id = p and q.callback_of_project_id is not null
                  and q.xmin = pg_current_xact_id()::xid
                  and gc_assigned_member(new.company_id, q.callback_of_project_id)) then
      return new;
    end if;
    raise exception 'not_assigned: This job is not assigned to you.' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
