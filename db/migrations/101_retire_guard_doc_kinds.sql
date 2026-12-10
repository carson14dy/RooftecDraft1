-- 101: A28 S2, the job frame's Retire and Add file.
--   * A job with an executed agreement that is not cancelled cannot be retired (the route answers 409 agreement_executed; this is the
--     second layer). A cancelled agreement (state 'cancelled') does not block, and a closed-out job is not retired by closing, so a
--     finished job is not trapped. The trigger fires only when status moves to 'retired'.
--   * job_document.kind gains 'insurance_paper' and 'supplier_file' (W34's Insurance and Supplier; 'permit' and 'other' exist).
create function project_retire_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if new.status = 'retired' and old.status is distinct from 'retired'
     and exists (select 1 from agreement a where a.company_id = new.company_id and a.project_id = new.id and a.state = 'executed') then
    raise exception 'agreement_executed: this job has an executed agreement, so it cannot be retired; cancel the agreement first' using errcode = 'RT409';
  end if;
  return new;
end
$$;
revoke all on function project_retire_guard() from public;
create trigger project_retire_guard before update of status on project for each row execute function project_retire_guard();

alter table job_document drop constraint job_document_kind_check;
alter table job_document add constraint job_document_kind_check check (kind in ('receipt', 'return_photo', 'delivery_photo', 'shift_code_photo',
  'inspection_document', 'warranty_registration', 'exemption_certificate', 'field_form', 'insurance_certificate', 'w9', 'subcontract', 'workers_comp',
  'permit', 'other', 'insurance_paper', 'supplier_file'));
