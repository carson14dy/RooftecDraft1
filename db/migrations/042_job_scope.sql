-- 042: own jobs and assigned jobs (A15; plan 1.4, 1.4a). Second layer behind the routes: the API and the database say the same.
--
-- 1. project.sold_by: the person who sold the job. "Own job" for Sales is a job they sold or are accountable for. Set when Sales enter the
--    lead themselves; changed only by the Owner or an Admin; the audit trail already follows the project.
-- 2. project_gc_assignment: the job's assigned General contractor. An assignment ends and is never deleted (who, assigned by, when, ended).
--    The Owner, an Admin or a Project manager assigns; nobody else.
-- 3. The job-scope rule for the General contractor's writes (Carson, 2026-11-17, question E14). With one General contractor in the
--    company his Materials, Production and Closeout writes are accepted on every job; with two or more, only on a job assigned to him,
--    and refused elsewhere with "This job is not assigned to you." Photos and readiness sign-offs follow the assignment in both cases.

-- ---------- 1. sold by ----------
alter table project add column sold_by text references auth_user ("id");
create index project_sold_by_idx on project (company_id, sold_by) where sold_by is not null;

create function project_sold_by_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if new.sold_by is not null and (tg_op = 'INSERT' or new.sold_by is distinct from old.sold_by) then
    if not exists (select 1 from membership m where m.company_id = new.company_id and m.user_id = new.sold_by and m.revoked_at is null
                    and m.role in ('estimator', 'owner_admin')) then
      raise exception 'a job is sold by an active Sales member, the Owner or an Admin of the company' using errcode = 'check_violation';
    end if;
    -- Sales enter their own lead as its seller; any other name is the Owner's or an Admin's to set.
    if not is_active_member(new.company_id, array['owner_admin']::member_role[])
       and not (tg_op = 'INSERT' and new.sold_by = app_user_id()) then
      raise exception 'only an active Owner/Admin names who sold a job' using errcode = 'insufficient_privilege';
    end if;
  end if;
  -- "Accountable for" makes a job a Sales person's own, so it is not theirs to take: only the Owner, an Admin or a Project manager changes it;
  -- a lead Sales enter themselves names themselves.
  if tg_op = 'UPDATE' and new.accountable_user_id is distinct from old.accountable_user_id
     and not is_active_member(new.company_id, array['owner_admin', 'project_manager']::member_role[]) then
    raise exception 'only an active Owner, Admin or Project manager changes who is accountable for a job' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' and new.accountable_user_id is distinct from app_user_id()
     and not is_active_member(new.company_id, array['owner_admin', 'project_manager']::member_role[]) then
    raise exception 'only an active Owner, Admin or Project manager names someone else as accountable for a lead' using errcode = 'insufficient_privilege';
  end if;
  -- The General contractor moves a job between stages through project_stage_status; he changes no column of the job itself.
  if tg_op = 'UPDATE' and is_active_member(new.company_id, array['general_contractor']::member_role[]) then
    raise exception 'a General contractor changes no lead: stage moves go through the stage status' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'UPDATE' and new.sold_by is distinct from old.sold_by and not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin changes who sold a job' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger project_sold_by_guard before insert or update on project for each row execute function project_sold_by_guard();
revoke all on function project_sold_by_guard() from public;

-- ---------- 2. the assigned General contractor ----------
create table project_gc_assignment (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  membership_id uuid not null,
  assigned_by text not null references auth_user ("id"),
  assigned_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by text references auth_user ("id"),
  unique (company_id, id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, membership_id) references membership (company_id, id),
  constraint gc_assignment_ended_together check ((ended_at is null) = (ended_by is null))
);
-- One active General contractor per job; the history keeps every earlier one.
create unique index project_gc_assignment_active on project_gc_assignment (company_id, project_id) where ended_at is null;
create index project_gc_assignment_member on project_gc_assignment (company_id, membership_id) where ended_at is null;

create function project_gc_assignment_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if not is_active_member(new.company_id, array['owner_admin', 'project_manager']::member_role[]) then
    raise exception 'only an active Owner, Admin or Project manager assigns a job' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' then
    if not exists (select 1 from membership m where m.company_id = new.company_id and m.id = new.membership_id and m.revoked_at is null and m.role = 'general_contractor') then
      raise exception 'a job is assigned to an active General contractor of the company' using errcode = 'check_violation';
    end if;
    new.assigned_by := app_user_id();
    new.assigned_at := now();
    if new.ended_at is not null or new.ended_by is not null then
      raise exception 'an assignment starts open' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  -- An assignment only ends, once.
  if new.id <> old.id or new.company_id <> old.company_id or new.project_id <> old.project_id or new.membership_id <> old.membership_id
     or new.assigned_by <> old.assigned_by or new.assigned_at <> old.assigned_at or old.ended_at is not null then
    raise exception 'an assignment only ends, once' using errcode = 'insufficient_privilege';
  end if;
  new.ended_by := app_user_id();
  new.ended_at := now();
  return new;
end
$$;
create trigger project_gc_assignment_guard before insert or update on project_gc_assignment for each row execute function project_gc_assignment_guard();
create trigger project_gc_assignment_no_delete before delete on project_gc_assignment for each row execute function append_only();
create trigger project_gc_assignment_no_truncate before truncate on project_gc_assignment for each statement execute function append_only();
create trigger project_gc_assignment_audit after insert or update on project_gc_assignment for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on project_gc_assignment for each statement execute function refuse_link_writes();
revoke all on function project_gc_assignment_guard() from public;

alter table project_gc_assignment enable row level security;
alter table project_gc_assignment force row level security;
create policy tenant on project_gc_assignment using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert, update on project_gc_assignment to rooftec_app;

-- ---------- 3. the job-scope rule ----------
-- The request user's membership when it is an active General contractor of the company, else null.
create function gc_member(p_company uuid) returns uuid
  language sql stable set search_path = public, pg_temp
  as $$
    select m.id from membership m
     where m.company_id = p_company and m.user_id = app_user_id() and m.revoked_at is null and m.role = 'general_contractor'
  $$;

-- True when the request user is an active General contractor with an open assignment on this job.
create function gc_assigned_member(p_company uuid, p_project uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$
    select exists (
      select 1 from project_gc_assignment a
       where a.company_id = p_company and a.project_id = p_project and a.ended_at is null and a.membership_id = gc_member(p_company))
  $$;
revoke all on function gc_member(uuid), gc_assigned_member(uuid, uuid) from public;
grant execute on function gc_member(uuid), gc_assigned_member(uuid, uuid) to rooftec_app;

-- Materials, Production and Closeout writes (the count rule): one General contractor in the company works every job; with two or more,
-- each works the jobs assigned to him. The job is the row's own project_id, a line's order, an event's line, or a callback's source job.
create function gc_job_scope_guard() returns trigger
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
    raise exception 'not_assigned: This job is not assigned to you.' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
revoke all on function gc_job_scope_guard() from public;

-- Photos and the readiness sign-off (the assignment rule, whatever the count): a General contractor writes them only on his own job.
create function gc_assigned_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if gc_member(new.company_id) is not null and not gc_assigned_member(new.company_id, new.project_id) then
    raise exception 'not_assigned: This job is not assigned to you.' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
revoke all on function gc_assigned_guard() from public;

-- Sales act on their own jobs only (plan 1.4b: the Project manager does what Sales do on every job): a quote option, a quote version or a
-- delivery on a job they neither sold nor are accountable for is refused. The Owner, an Admin and the Project manager are not asked.
create function sales_own_job_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if is_active_member(new.company_id, array['estimator']::member_role[])
     and not exists (select 1 from project p where p.company_id = new.company_id and p.id = new.project_id
                      and (p.sold_by = app_user_id() or p.accountable_user_id = app_user_id())) then
    raise exception 'not_your_job: This job is not yours: you act on a job you sold.' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
revoke all on function sales_own_job_guard() from public;
create trigger a15_sales_own_job before insert on estimate_option for each row execute function sales_own_job_guard();
create trigger a15_sales_own_job before insert on estimate_version for each row execute function sales_own_job_guard();
create trigger a15_sales_own_job before insert on delivery for each row execute function sales_own_job_guard();

do $$
declare t text;
begin
  -- "a15_" sorts before the tables' own guards, so the one plain reason answers first.
  foreach t in array array['material_order', 'material_order_line', 'material_event', 'supplier_cost_event', 'cost_entry', 'schedule_entry',
                           'work_order_version', 'permit', 'site_review', 'punch_item', 'closeout_check', 'completion_record', 'warranty_record', 'crew_assignment', 'project_stage_status', 'project'] loop
    execute format('create trigger a15_gc_job_scope before insert or update on %I for each row execute function gc_job_scope_guard()', t);
  end loop;
  foreach t in array array['photo', 'readiness_signoff'] loop
    execute format('create trigger a15_gc_assigned before insert or update on %I for each row execute function gc_assigned_guard()', t);
  end loop;
end
$$;

-- A General contractor signs readiness on a job assigned to him (the Owner, an Admin, a Project manager and a member with the grant sign as before).
do $$
declare
  def text := pg_get_functiondef('readiness_signoff_guard()'::regprocedure);
  pat constant text := 'if not readiness_signer\(new\.company_id\) then';
begin
  if regexp_count(def, pat) <> 1 then
    raise exception '042: readiness_signoff_guard names the signer check in % places, expected 1', regexp_count(def, pat);
  end if;
  execute regexp_replace(def, pat, 'if not (readiness_signer(new.company_id) or gc_assigned_member(new.company_id, new.project_id)) then');
end
$$;
