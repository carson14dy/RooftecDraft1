-- 142: a confirmed studio line is a measured studio_model_total (studio intake follow-up, Carson 2026-12-10).
--
-- method_fits_kind: roof_area, the five edges and the two counts also allow studio_model_total (never plan_area).
-- label_fits_method already maps every method but typed_report_total to 'measured'; waste_only_typed already
-- excludes studio_model_total (includes_waste needs typed_report_total). Both stay as they are.
alter table measurement drop constraint method_fits_kind;
alter table measurement add constraint method_fits_kind check (
  case kind
    when 'roof_area' then method in ('sloped_area_on_roof', 'typed_report_total', 'studio_model_total')
    when 'plan_area' then method = 'footprint'
    when 'roof_vent' then method in ('count', 'typed_report_total', 'studio_model_total')
    when 'pipe_boot' then method in ('count', 'typed_report_total', 'studio_model_total')
    else method in ('tape', 'typed_report_total', 'studio_model_total')
  end);

-- The confirmation guard accepts studio_model_total/measured, and still typed_report_total/entered so draft-1 rows restore.
create or replace function studio_import_confirmation_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  l studio_import_line%rowtype;
  i studio_import%rowtype;
  m measurement%rowtype;
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin', 'estimator', 'project_manager', 'general_contractor']::member_role[]) then
      raise exception 'only an active Owner/Admin, Sales, Project manager or General contractor confirms a studio line' using errcode = 'insufficient_privilege';
    end if;
    new.confirmed_by := app_user_id();
    new.confirmed_at := now();
  end if;
  select * into l from studio_import_line x where x.company_id = new.company_id and x.id = new.line_id;
  select * into i from studio_import x where x.company_id = new.company_id and x.id = l.import_id;
  select * into m from measurement x where x.company_id = new.company_id and x.id = new.measurement_id;
  if l.label <> 'draft' or l.kind not in ('roof_area', 'eave', 'rake', 'ridge', 'hip', 'valley') then
    raise exception 'only a draft area or edge line of a studio file is confirmed into a measurement' using errcode = 'check_violation';
  end if;
  if l.id is null or i.id is null or m.id is null then
    raise exception 'the confirmation names a line, its import and a measurement that must all exist' using errcode = 'check_violation';
  end if;
  if l.value is null and not (new.as_zero and l.studio_zero) then
    raise exception 'an unknown studio line is not confirmed (only a line the file wrote as 0 is, on purpose, as zero)' using errcode = 'check_violation';
  end if;
  if new.as_zero and not (l.studio_zero and l.value is null) then
    raise exception 'as_zero is for a line the file wrote as 0' using errcode = 'check_violation';
  end if;
  if m.value = 0 and not new.as_zero then
    raise exception 'a measurement of 0 is confirmed only on purpose, as zero' using errcode = 'check_violation';
  end if;
  if not ((m.method::text = 'studio_model_total' and m.label::text = 'measured')
       or (m.method::text = 'typed_report_total' and m.label::text = 'entered')) then
    raise exception 'a confirmed studio line is a studio model total, label measured (or, from draft 1, a typed report total, label entered)' using errcode = 'check_violation';
  end if;
  if m.property_id is distinct from i.property_id or m.project_id is distinct from i.project_id then
    raise exception 'the measurement carries the line''s kind and value on the same job' using errcode = 'check_violation';
  end if;
  if m.uncertainty is distinct from l.uncertainty then
    raise exception 'the measurement carries the line''s uncertainty' using errcode = 'check_violation';
  end if;
  if m.kind::text <> l.kind or m.value is distinct from coalesce(l.value, 0) or m.retracted or m.project_id is distinct from i.project_id then
    raise exception 'the measurement carries the line''s kind and value on the same job' using errcode = 'check_violation';
  end if;
  return new;
end
$$;
revoke all on function studio_import_confirmation_guard() from public;
