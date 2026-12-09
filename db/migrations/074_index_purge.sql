-- 074: the Index's delete for good (A47 engine, T3).
--   * index_action may now hold a 'purge'. Its project_id stays plain data with no foreign key (073), so the answer to a repeat press
--     outlives the job.
--   * index_purge_project(project, note): the one way a job is erased. The app role gets no DELETE on any table; this SECURITY DEFINER
--     function (owner's rights, pinned search path, executable by rooftec_app only) checks the job is in the caller's company and is
--     deleted (073), locks it, writes the note, empties the draft and log rows named below, and deletes the project. There is no second
--     copy of the refusal rules here: every other foreign key onto project stays and refuses with 23503 (default deny). The server
--     (server/index-delete.ts) reads the same keys from pg_constraint first and answers in words.
--   * project_step_entered and project_lead_type stay append-only (UPDATE, TRUNCATE, and DELETE by anyone) except for one case: a DELETE
--     inside this function, which sets a transaction-local flag naming the job, on a job that is deleted. Every other table keeps append_only().
--   * The flag rooftec_purge.project is not request context (the app. names are); it opens nothing alone, because the app role has no
--     DELETE on those tables, so only this function's owner rights can reach the trigger's one case.
--   * What a purge leaves: audit_event rows. The project, project_contact and project_stage_status deletes are audited (before image
--     kept). The step and lead-type tables are audited on insert only, so their deletes leave no row and their insert rows stay.
alter table index_action drop constraint index_action_action_check;
alter table index_action add constraint index_action_action_check check (action in ('delete', 'restore', 'purge'));

create function append_only_unless_purge() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if tg_op = 'DELETE'
     and nullif(current_setting('rooftec_purge.project', true), '') = old.project_id::text
     and exists (select 1 from project p where p.id = old.project_id and p.company_id = old.company_id and p.deleted_at is not null) then
    return old;
  end if;
  raise exception '% is append-only: corrections arrive as new rows (invariant 5)', tg_table_name
    using errcode = 'insufficient_privilege';
end
$$;
revoke all on function append_only_unless_purge() from public;
drop trigger project_step_entered_append_only on project_step_entered;
create trigger project_step_entered_append_only before update or delete on project_step_entered for each row execute function append_only_unless_purge();
drop trigger project_lead_type_append_only on project_lead_type;
create trigger project_lead_type_append_only before update or delete on project_lead_type for each row execute function append_only_unless_purge();

create function index_purge_project(p_project uuid, p_note text) returns void
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  v_company uuid := app_company_id();
  v_deleted timestamptz;
begin
  if v_company is null or app_link_id() is not null then
    raise exception 'a purge needs a signed-in member' using errcode = 'insufficient_privilege';
  end if;
  select deleted_at into v_deleted from project where id = p_project and company_id = v_company for update;
  if not found then
    raise exception 'no such job' using errcode = 'P0002';
  end if;
  if v_deleted is null then
    raise exception 'only a deleted job is deleted for good' using errcode = '55000';
  end if;
  update project set delete_note = coalesce(p_note, delete_note) where id = p_project and company_id = v_company;
  delete from project_stage_status where company_id = v_company and project_id = p_project;
  delete from project_contact where company_id = v_company and project_id = p_project;
  perform set_config('rooftec_purge.project', p_project::text, true);
  delete from project_step_entered where company_id = v_company and project_id = p_project;
  delete from project_lead_type where company_id = v_company and project_id = p_project;
  perform set_config('rooftec_purge.project', '', true);
  delete from project where id = p_project and company_id = v_company;
end
$$;
revoke all on function index_purge_project(uuid, text) from public;
grant execute on function index_purge_project(uuid, text) to rooftec_app;
