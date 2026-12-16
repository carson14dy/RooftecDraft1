-- 365 (Gates 3, measuring): a hidden condition with no photo is a warning, not a refusal (docs/spec/acknowledge.md, "Trigger twins").
-- hidden_condition_photo_check is 076's, with one change: the commit-time check lets the report through when the person acknowledged
-- 'inspection.hidden_condition_without_photo' for the job (server/inspection.ts records the press in the same transaction, before the write).
-- Carson, 2026-12-16: "Nothing for the owner should be blocked".
create or replace function hidden_condition_photo_check() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not exists (select 1 from inspection_photo i where i.company_id = new.company_id and i.hidden_condition_id = new.id)
     and not warning_acknowledged('project', new.project_id::text, 'inspection.hidden_condition_without_photo') then
    raise exception 'hidden_photo_missing: a hidden condition is reported with at least one photo of the job' using errcode = 'RT409';
  end if;
  return null;
end
$$;
