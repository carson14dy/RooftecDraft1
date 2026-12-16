-- 363: deleting an area that records still carry (Carson, 2026-12-16: "Nothing for the owner should be blocked"). The route warns, and on
-- Acknowledge calls area_move_records(from, to): every record that carries the area now carries another area of the same company, then the
-- area is deleted. Nothing is orphaned.
--
-- Most of the tagged tables are append-only or pinned (181, 182, 024, 100, 051, 140, 310). Each guard below gets one narrow exemption:
-- an UPDATE that changes area_id and nothing else (revision and updated_at aside), made inside area_move_records, which runs as the table
-- owner and names the area it moves from in the transaction-local setting rooftec.area_move. The runtime role (rooftec_app) never passes
-- area_move_active, so no request can use it directly. Each function is copied from its latest definition (named in its comment).
-- project.rule_set_key is not touched: a job keeps the rule set it was pinned with. Its zone is read through its area (251), so a moved
-- job's days follow the new area's zone; the route's warning says so.

create function area_move_active(p_from uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$ select current_user <> 'rooftec_app' and p_from is not null and coalesce(current_setting('rooftec.area_move', true), '') = p_from::text $$;
revoke all on function area_move_active(uuid) from public;
grant execute on function area_move_active(uuid) to rooftec_app;

-- True when this UPDATE is the move: the area changed to another and nothing else did.
create function area_move_only(p_old jsonb, p_new jsonb) returns boolean
  language sql immutable set search_path = public, pg_temp
  as $$ select (p_new - array['area_id', 'revision', 'updated_at']) = (p_old - array['area_id', 'revision', 'updated_at'])
              and (p_new ->> 'area_id') is not null and (p_new ->> 'area_id') is distinct from (p_old ->> 'area_id') $$;
revoke all on function area_move_only(jsonb, jsonb) from public;
grant execute on function area_move_only(jsonb, jsonb) to rooftec_app;

-- append_only as of 310, plus the move (an update of area_id alone).
create function append_only_area_move() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if tg_op = 'UPDATE' and area_move_active(old.area_id) and area_move_only(to_jsonb(old), to_jsonb(new)) then
    return new;
  end if;
  if tg_op = 'DELETE' and coalesce(current_setting('rooftec_sample.purge', true), '') = 'on' and current_user <> 'rooftec_app' then
    return old;
  end if;
  raise exception '% is append-only: corrections arrive as new rows (invariant 5)', tg_table_name
    using errcode = 'insufficient_privilege';
end
$$;
revoke all on function append_only_area_move() from public;

drop trigger job_document_append_only on job_document;
create trigger job_document_append_only before update or delete on job_document for each row execute function append_only_area_move();
drop trigger canvass_event_append_only on canvass_event;
create trigger canvass_event_append_only before update or delete on canvass_event for each row execute function append_only_area_move();
drop trigger city_tag_change_no_update on city_tag_change;
create trigger city_tag_change_no_update before update or delete on city_tag_change for each row execute function append_only_area_move();
drop trigger city_export_upload_no_update on city_export_upload;
create trigger city_export_upload_no_update before update or delete on city_export_upload for each row execute function append_only_area_move();
drop trigger city_permit_export_no_update on city_permit_export;
create trigger city_permit_export_no_update before update or delete on city_permit_export for each row execute function append_only_area_move();
drop trigger studio_import_append_only on studio_import;
create trigger studio_import_append_only before update or delete on studio_import for each row execute function append_only_area_move();

-- project_area_pin as of 181: the rule set stays pinned always; the area moves only inside area_move_records.
create or replace function project_area_pin() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if new.rule_set_key is distinct from old.rule_set_key then
    raise exception 'area_pinned: a project''s area and rule set are pinned when it is created' using errcode = 'RT409';
  end if;
  if new.area_id is distinct from old.area_id and not (area_move_active(old.area_id) and new.area_id is not null) then
    raise exception 'area_pinned: a project''s area and rule set are pinned when it is created' using errcode = 'RT409';
  end if;
  return new;
end
$$;

-- city_refresh_run_region_pin as of 182: the region stays; the area moves only inside area_move_records.
create or replace function city_refresh_run_region_pin() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if new.region_key <> old.region_key
     or (new.area_id is distinct from old.area_id and not (area_move_active(old.area_id) and new.area_id is not null)) then
    raise exception 'a refresh run keeps its region and area' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;

-- job_model_file_guard as of 100, plus the move.
create or replace function job_model_file_guard() returns trigger
  language plpgsql
  set search_path = public, pg_temp
  as $$
begin
  if area_move_active(old.area_id) and area_move_only(to_jsonb(old), to_jsonb(new)) then
    return new;
  end if;
  if new.id <> old.id or new.company_id <> old.company_id or new.project_id <> old.project_id or new.blob_key <> old.blob_key
      or new.sha256 <> old.sha256 or new.byte_size <> old.byte_size or new.file_name <> old.file_name or new.media_type <> old.media_type
      or new.attached_by <> old.attached_by or new.attached_at <> old.attached_at or new.created_at <> old.created_at
      or old.ended_at is not null or new.ended_at is null then
    raise exception 'a model file only ends, once; it is never changed or deleted' using errcode = 'insufficient_privilege';
  end if;
  if not is_active_member(old.company_id, array['owner_admin']::member_role[]) or new.ended_by <> app_user_id() then
    raise exception 'only an active Owner/Admin ends a model file' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;

-- territory_guard as of 024, plus the move (a retired territory moves too; its revision still counts up).
create or replace function territory_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if tg_op = 'UPDATE' and area_move_active(old.area_id) and area_move_only(to_jsonb(old), to_jsonb(new)) then
    new.revision := old.revision + 1;
    new.updated_at := now();
    return new;
  end if;
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin manages territories' using errcode = 'insufficient_privilege';
  end if;
  if new.assigned_to is not null and not exists (
       select 1 from membership m where m.company_id = new.company_id and m.id = new.assigned_to
          and m.revoked_at is null and m.role in ('owner_admin', 'estimator')) then
    raise exception 'a territory is assigned to an active Owner/Admin or Estimator' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := app_user_id();
    new.created_at := now();
    new.revision := 1;
  else
    if old.retired_at is not null then
      raise exception 'territory_retired: a retired territory stays as it was' using errcode = 'RT409';
    end if;
    if new.area is distinct from old.area or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
       or new.company_id is distinct from old.company_id then
      raise exception 'a territory''s area and origin stay as drawn; draw a new one instead' using errcode = 'check_violation';
    end if;
    new.revision := old.revision + 1;
  end if;
  new.updated_at := now();
  return new;
end
$$;

-- Moves every record that carries p_from to p_to (both this company's areas), as the owner, and answers the counts per table.
-- A storm-day notice already recorded for the same day in the target is dropped from the source (one notice per area and day).
create function area_move_records(p_from uuid, p_to uuid) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  t text;
  n bigint;
  out jsonb := '{}'::jsonb;
begin
  if app_company_id() is null or p_from = p_to
     or not exists (select 1 from area where company_id = app_company_id() and id = p_from)
     or not exists (select 1 from area where company_id = app_company_id() and id = p_to) then
    raise exception 'area_move: both areas must be this company''s, and different' using errcode = 'check_violation';
  end if;
  if not is_active_member(app_company_id(), array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin moves records between areas' using errcode = 'insufficient_privilege';
  end if;
  perform set_config('rooftec.area_move', p_from::text, true);
  delete from storm_day_notice_sent s where s.company_id = app_company_id() and s.area_id = p_from
     and exists (select 1 from storm_day_notice_sent o where o.company_id = s.company_id and o.area_id = p_to and o.storm_day = s.storm_day);
  foreach t in array array['property', 'project', 'photo', 'job_document', 'job_model_file', 'studio_import', 'watched_address', 'territory',
                           'canvass_event', 'city_refresh_run', 'city_tag_change', 'city_export_upload', 'city_permit_export', 'storm_day_notice_sent'] loop
    execute format('update %I set area_id = $2 where company_id = app_company_id() and area_id = $1', t) using p_from, p_to;
    get diagnostics n = row_count;
    if n > 0 then out := out || jsonb_build_object(t, n); end if;
  end loop;
  perform set_config('rooftec.area_move', '', true);
  return out;
end
$$;
revoke all on function area_move_records(uuid, uuid) from public;
grant execute on function area_move_records(uuid, uuid) to rooftec_app;
