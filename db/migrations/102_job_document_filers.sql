-- 102: A28 S3, "Add file" on a job (plan W34; permissions.md: the Project manager, Sales on their own jobs and the General contractor
-- on a job assigned to him add files).
--   * job_document_guard now lets, for a project file (project_id set): the Owner/Admin file any kind; the Project manager file any kind but
--     a supplier file on a job that is not deleted; Sales file on a job they sold or are accountable for (sales_own_job_guard's rule, 042);
--     the General contractor file on a job assigned to him (gc_assigned_member, 042); Crew keep the 028 rule (assigned, four field kinds).
--     That wider rule is for the four W34 kinds only (permit, insurance_paper, other, supplier_file); an older kind (receipt, delivery, return and
--     shift code photos, inspection papers, warranty registrations, field forms) keeps its 028 filers: the Owner/Admin and assigned Crew.
--     A supplier file (supplier costs) is the Owner's or an Admin's alone. A crew member's papers (no project) stay the Owner's or an Admin's.
--   * job_document.file_name: the name the uploader typed, a plain name (no path, no control character), at most 200 characters; null for
--     the rows filed before. Rows stay append-only: a name never changes and a file is never overwritten.
alter table job_document add column file_name text
  check (file_name is null or (length(file_name) between 1 and 200 and file_name = btrim(file_name) and file_name !~ '[\\/[:cntrl:]]'));

create or replace function job_document_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    if new.project_id is null then
      raise exception 'only an active Owner/Admin files a crew member''s documents' using errcode = 'insufficient_privilege';
    end if;
    if new.kind = 'supplier_file' then
      raise exception 'only an active Owner/Admin files a supplier file' using errcode = 'insufficient_privilege';
    end if;
    -- Only the four W34 kinds take the wider filers; an older operational kind keeps its 028 filers (Owner/Admin, assigned Crew).
    if new.kind not in ('permit', 'insurance_paper', 'other', 'supplier_file')
       and not is_active_member(new.company_id, array['crew']::member_role[]) then
      raise exception 'only an active Owner/Admin files this kind of document, and Crew the delivery, return, shift code and field form photos of a job they are assigned to' using errcode = 'insufficient_privilege';
    end if;
    if is_active_member(new.company_id, array['crew']::member_role[]) then
      if new.kind not in ('delivery_photo', 'return_photo', 'shift_code_photo', 'field_form')
         or not exists (select 1 from crew_assignment a where a.company_id = new.company_id and a.project_id = new.project_id
                        and a.user_id = app_user_id() and a.ended_at is null) then
        raise exception 'Crew file only the delivery, return, shift code and field form photos of a job they are assigned to' using errcode = 'insufficient_privilege';
      end if;
    elsif is_active_member(new.company_id, array['project_manager']::member_role[]) then
      if not exists (select 1 from project p where p.company_id = new.company_id and p.id = new.project_id and p.deleted_at is null) then
        raise exception 'this job is not open' using errcode = 'insufficient_privilege';
      end if;
    elsif is_active_member(new.company_id, array['estimator']::member_role[]) then
      if not exists (select 1 from project p where p.company_id = new.company_id and p.id = new.project_id and p.deleted_at is null
                      and (p.sold_by = app_user_id() or p.accountable_user_id = app_user_id())) then
        raise exception 'not_your_job: This job is not yours: you act on a job you sold.' using errcode = 'insufficient_privilege';
      end if;
    elsif is_active_member(new.company_id, array['general_contractor']::member_role[]) then
      if not gc_assigned_member(new.company_id, new.project_id)
         or not exists (select 1 from project p where p.company_id = new.company_id and p.id = new.project_id and p.deleted_at is null) then
        raise exception 'not_assigned: This job is not assigned to you.' using errcode = 'insufficient_privilege';
      end if;
    else
      raise exception 'your role does not file documents' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if new.kind in ('insurance_certificate', 'w9', 'subcontract', 'workers_comp', 'exemption_certificate') and new.crew_member_id is null then
    raise exception 'a % belongs to a crew member', new.kind using errcode = 'check_violation';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
