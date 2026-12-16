-- 368 (Gates 3, production): the database half of the warn + Acknowledge block for the production rules (docs/spec/acknowledge.md "Trigger twins").
-- Carson, 2026-12-16: "Nothing for the owner should be blocked". Each guard below is its live definition (028/029, widened by 037 and 104,
-- the time zone by 251) with ONLY the converted raises changed: they pass when the route has recorded the press
-- (warning_acknowledged(subject table, subject id, key); the subject is the job).
-- Redefined: work_day_guard, schedule_entry_guard, site_review_guard, work_order_version_guard, work_order_acceptance_guard.
-- Also: the one-open-proposal-per-job unique index (105) becomes a plain index, so a second open work-day proposal can be written once acknowledged
-- (the route warns first, 'workday.second_open_proposal'; its per-job lock still keeps the check and the write together).
-- Not touched: material_day_guard (lien ledger), every permit data rule, every money line, every stale-revision / "moved" concurrency check.

CREATE OR REPLACE FUNCTION public.work_day_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  a agreement%rowtype;
  cm crew_member%rowtype;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin logs work days' using errcode = 'insufficient_privilege';
  end if;
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a work day belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if a.state <> 'executed' and not warning_acknowledged('project', a.project_id::text, 'workday.before_execution') then
    raise exception 'not_executed: work days are logged on an executed agreement' using errcode = 'RT409';
  end if;
  if new.work_day < (a.executed_at at time zone a.time_zone)::date or new.work_day > (now() at time zone a.time_zone)::date then
    raise exception 'a work day is between the executed day and today, in the agreement''s local time (CLK-1)' using errcode = 'check_violation';
  end if;
  if new.corrects_id is not null and not exists (select 1 from work_day w where w.company_id = new.company_id and w.id = new.corrects_id
                                                  and w.agreement_id = new.agreement_id and w.kind = new.kind) then
    raise exception 'a correction names a work day of the same agreement and the same kind' using errcode = 'check_violation';
  end if;
  if new.crew_member_id is not null then
    select * into cm from crew_member x where x.company_id = new.company_id and x.id = new.crew_member_id;
    if not found then
      raise exception 'a crew work day names a crew member of its own company' using errcode = 'foreign_key_violation';
    end if;
    if not cm.active and not warning_acknowledged('project', a.project_id::text, 'workday.crew_inactive') then
      raise exception 'crew_inactive: this crew member is no longer active' using errcode = 'RT409';
    end if;
  end if;
  new.entered_by := app_user_id();
  new.entered_at := now();
  new.entered_xact := current_xact();
  return new;
end
$function$;

CREATE OR REPLACE FUNCTION public.schedule_entry_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  head schedule_entry%rowtype;
  have_head boolean;
  crew_active boolean;
  changed boolean;
begin
  if not is_active_member(new.company_id, array['owner_admin', 'general_contractor']::member_role[]) then
    raise exception 'only an active Owner/Admin or General contractor keeps the schedule' using errcode = 'insufficient_privilege';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('schedule_entry:' || new.project_id::text || ':' || new.kind, 0));
  select s.* into head from schedule_entry s
   where s.company_id = new.company_id and s.project_id = new.project_id and s.kind = new.kind
     and not exists (select 1 from schedule_entry n where n.company_id = s.company_id and n.supersedes_id = s.id)
   limit 1;
  have_head := found;
  if have_head then
    if new.supersedes_id is distinct from head.id then
      raise exception 'schedule_moved: a new % entry supersedes the latest one of this project', new.kind using errcode = 'RT409';
    end if;
  elsif new.supersedes_id is not null then
    raise exception 'schedule_moved: the first % entry of a project supersedes nothing', new.kind using errcode = 'RT409';
  end if;
  -- A reason is required exactly when a superseding entry moves the dates or the crew, or cancels; never otherwise.
  -- Bringing a cancelled entry back is a change too: it names its reason.
  changed := have_head and (new.starts_on is distinct from head.starts_on or new.ends_on is distinct from head.ends_on
                            or new.crew_member_id is distinct from head.crew_member_id or new.status = 'cancelled'
                            or head.status = 'cancelled');
  if changed and new.reschedule_reason is null and not warning_acknowledged('project', new.project_id::text, 'schedule.reason_missing') then
    raise exception 'reschedule_reason: a move of the dates or crew, a cancellation, or the return of a cancelled entry, names its reason' using errcode = 'check_violation';
  end if;
  if not changed and new.reschedule_reason is not null then
    raise exception 'reschedule_reason: a first entry or a confirmation of the same dates and crew has no reschedule reason' using errcode = 'check_violation';
  end if;
  -- Active is checked only when the crew changes and the entry is not a cancellation: a cancel that keeps the crew member
  -- (who may have left since) must go through. Un-cancelling is checked again, like a new assignment.
  if new.crew_member_id is not null and new.status <> 'cancelled'
     and (not have_head or new.crew_member_id is distinct from head.crew_member_id or head.status = 'cancelled') then
    select c.active into crew_active from crew_member c where c.company_id = new.company_id and c.id = new.crew_member_id;
    if not found then
      raise exception 'a schedule entry names a crew member of its own company' using errcode = 'foreign_key_violation';
    end if;
    if not crew_active and not warning_acknowledged('project', new.project_id::text, 'schedule.crew_inactive') then
      raise exception 'crew_inactive: the crew member is not active' using errcode = 'RT409';
    end if;
  end if;
  if new.confirmation_document_id is not null and not exists (
       select 1 from job_document d where d.company_id = new.company_id and d.id = new.confirmation_document_id and d.project_id = new.project_id) then
    raise exception 'a confirmation document is a document of the same project' using errcode = 'check_violation';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$function$;

CREATE OR REPLACE FUNCTION public.site_review_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not (readiness_signer(new.company_id) or is_active_member(new.company_id, array['general_contractor']::member_role[])) then
    raise exception 'only an active Owner/Admin, Project manager, General contractor or a member with the readiness grant records a site review' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from schedule_entry e where e.company_id = new.company_id and e.id = new.schedule_entry_id
                  and e.project_id = new.project_id and e.kind = 'install') then
    raise exception 'a site review is of an install entry of the same project' using errcode = 'check_violation';
  end if;
  -- Of the current install entry only: not one a later entry replaced. A cancelled one takes an acknowledgement.
  -- Same lock as the schedule's.
  perform pg_advisory_xact_lock(hashtextextended('schedule_entry:' || new.project_id::text || ':install', 0));
  if exists (select 1 from schedule_entry e where e.company_id = new.company_id and e.id = new.schedule_entry_id
              and (exists (select 1 from schedule_entry n where n.company_id = e.company_id and n.supersedes_id = e.id)
                   or (e.status = 'cancelled' and not warning_acknowledged('project', new.project_id::text, 'site_review.cancelled_entry')))) then
    raise exception 'schedule_moved: a site review is of the current install entry, which is not cancelled' using errcode = 'RT409';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$function$;

CREATE OR REPLACE FUNCTION public.work_order_version_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  a agreement%rowtype;
  head work_order_version%rowtype;
  have_head boolean;
  doc jsonb;
begin
  if not is_active_member(new.company_id, array['owner_admin', 'general_contractor']::member_role[]) then
    raise exception 'only an active Owner/Admin or General contractor writes a work order' using errcode = 'insufficient_privilege';
  end if;
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a work order belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if a.project_id <> new.project_id then
    raise exception 'a work order names the agreement of its own project' using errcode = 'check_violation';
  end if;
  if a.state <> 'executed' and not warning_acknowledged('project', a.project_id::text, 'workorder.before_execution') then
    raise exception 'not_executed: a work order is written on an executed agreement' using errcode = 'RT409';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('work_order:' || new.project_id::text, 0));
  if new.contract_version_id is distinct from agreement_contract_version(new.company_id, new.agreement_id) then
    raise exception 'contract_version_moved: the work order names the current contract version' using errcode = 'RT409';
  end if;
  select w.* into head from work_order_version w
   where w.company_id = new.company_id and w.project_id = new.project_id
     and not exists (select 1 from work_order_version n where n.company_id = w.company_id and n.supersedes_id = w.id)
   limit 1;
  have_head := found;
  if (have_head and (new.number is distinct from head.number + 1 or new.supersedes_id is distinct from head.id))
     or (not have_head and (new.number is distinct from 1 or new.supersedes_id is not null)) then
    raise exception 'work_order_moved: a new work order version follows the latest one of this project' using errcode = 'RT409';
  end if;
  begin
    doc := new.content_json::jsonb;
  exception when others then
    raise exception 'the work order content is a JSON document' using errcode = 'check_violation';
  end;
  if jsonb_typeof(doc) <> 'object' or doc -> 'schema' is distinct from to_jsonb(new.schema::text)
     or doc -> 'number' is distinct from to_jsonb(new.number) then
    raise exception 'the work order content is an object naming its schema and its own number' using errcode = 'check_violation';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$function$;

CREATE OR REPLACE FUNCTION public.work_order_acceptance_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v work_order_version%rowtype;
  m crew_member%rowtype;
begin
  -- Who may decide comes first, so a refused person learns nothing about the version.
  if new.on_behalf then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin records a decision on behalf of a crew member' using errcode = 'insufficient_privilege';
    end if;
  elsif not is_active_member(new.company_id, array['crew', 'general_contractor']::member_role[]) then
    raise exception 'only an active Crew or General contractor login decides for itself' using errcode = 'insufficient_privilege';
  end if;
  select * into v from work_order_version w where w.company_id = new.company_id and w.id = new.work_order_version_id;
  if not found then
    raise exception 'a decision names a work order version of its own company' using errcode = 'foreign_key_violation';
  end if;
  select * into m from crew_member c where c.company_id = new.company_id and c.id = new.crew_member_id;
  if not found then
    raise exception 'a decision names a crew member of its own company' using errcode = 'foreign_key_violation';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('work_order:' || v.project_id::text, 0));
  if exists (select 1 from work_order_version n where n.company_id = v.company_id and n.supersedes_id = v.id) then
    raise exception 'work_order_superseded: a newer work order version exists; decide on that one' using errcode = 'RT409';
  end if;
  if not new.on_behalf then
    if m.user_id is distinct from app_user_id() or not m.active
       or not (case when gc_member(new.company_id) is not null
                      then (select count(*) from membership g where g.company_id = new.company_id and g.role = 'general_contractor' and g.revoked_at is null) < 2
                           or gc_assigned_member(new.company_id, v.project_id)
                      else exists (select 1 from crew_assignment a where a.company_id = new.company_id and a.project_id = v.project_id
                                   and a.user_id = app_user_id() and a.ended_at is null) end) then
      raise exception 'a crew member decides only for themselves, on a job they are assigned to' using errcode = 'insufficient_privilege';
    end if;
  elsif not m.active and not warning_acknowledged('project', v.project_id::text, 'workorder.crew_inactive') then
    raise exception 'crew_inactive: the crew member is not active' using errcode = 'RT409';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$function$;

drop index work_day_proposal_one_open;
create index work_day_proposal_open_idx on work_day_proposal (company_id, project_id) where status = 'open';
