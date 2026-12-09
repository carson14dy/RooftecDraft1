-- 051: the City permit store and the City parcel store (A15c; plan 1.4i; docs/spec/permits-lead-source.md, data-model.md "City permits and parcels").
--
-- Two shared reference tables, the same for every company like the building index (022): city_permit and city_parcel hold every field the City
-- publishes, the permit's contractor name and the parcel's owner names and mailing address among them (Carson, 2026-11-17), with the raw record,
-- the raw dates as sent, the read time, the layer's "data as of" date and a source line. They hold no phone number and no email address. They are
-- never in git or a fixture: a person starts each refresh (nothing here is scheduled).
--
-- The field names are the layers' own, recorded in docs/research/city-permits.md (MR-01, MR-22, MR-26): the permits layer (Community/MapServer/3)
-- publishes OBJECTID, PERMITNUMBER, PERMITTYPE, PERMITSTATUS, WORKCLASS, APPLYDATE, ISSUEDATE, FINALIZEDATE, VALUATION, DwellingUnits, MAINADDRESS and
-- contractor_name; the parcel layer (Property/MapServer/1) carries a TAG and holds COUNTYID, COUNTY, LEGAL, FORM_SIGNEDBY, FORM_COMMENTS and the owner
-- fields. Every one has a typed column here, and the whole record is kept in raw besides.
--
-- What a company's export upload says (a description, a contractor) is that company's own record (city_permit_export), never written on the shared
-- permit row, so one company's file cannot change another company's tags or roof age.
--
-- Both stores are keyed by the layer's own OBJECTID, not by PERMITNUMBER or TAG: permit numbers repeat across rows (MR-08, cause unexplained: 21,367 Reshingle rows, 21,264
-- numbers), so a number is indexed and never unique. A tag change, an export line, a lookup and the roof age all go by number and apply to every
-- row with that number.
--
-- Request SQL (rooftec_app) has no grant on either store. It reads only through eight role-limited views (permit facts, permit private, parcel site,
-- parcel owner, parcel private, store status, the upload log and the export lines) that leave out the columns a role may not read (the database
-- repeats the route's role filter, 1.4i), and it writes the stores only through two SECURITY DEFINER functions (a permit page and a parcel page), each
-- of which checks an active Owner/Admin and the Owner/Admin's own open refresh run.
--
-- Four company tables under row-level security: city_tag_change, city_refresh_run (updated only for a failure and a resume), city_export_upload and
-- city_permit_export (append-only). city_permit_export has an insert grant and a select grant on its non-private columns only (never the description or
-- the contractor), no audit trigger (so a contractor name never reaches audit_event), and is read, description and contractor included, through
-- city_permit_facts (description: every office role that reads permit facts, for the company's own lines) and city_permit_private / the export log
-- (contractor: Owner/Admin).

-- ---------- the stores ----------
create table city_permit (
  -- The layer's OBJECTID, the key. PERMITNUMBER repeats across rows.
  object_id bigint primary key,
  permit_number text check (permit_number is null or length(permit_number) between 1 and 80),
  permit_type text,
  work_class text,
  status text,
  address text,
  address_key text generated always as (lower(btrim(regexp_replace(coalesce(address, ''), '[^A-Za-z0-9]+', ' ', 'g')))) stored,
  contractor_name text,
  valuation numeric(14, 2),
  dwelling_units numeric(8, 2),
  -- Dates as the layer sent them: epoch milliseconds, kept as sent (docs/spec/permits-lead-source.md "Dates"); never shifted.
  applied_ms bigint,
  issued_ms bigint,
  finalized_ms bigint,
  raw_dates jsonb not null default '{}',
  point geography(point, 4326),
  -- The whole record as the layer published it: every field, including those without a typed column.
  raw jsonb not null,
  read_at timestamptz not null default now(),
  data_as_of date not null,
  source_line text not null check (length(source_line) between 10 and 300),
  -- The refresh run that last saw this row. A run that has read the whole layer removes the rows no run of its own saw (a permit that left the layer).
  last_run uuid
);
create index city_permit_number_idx on city_permit (permit_number);
create index city_permit_address_idx on city_permit (address_key text_pattern_ops);
create index city_permit_point_idx on city_permit using gist (point);
create index city_permit_status_idx on city_permit (status);

create table city_parcel (
  -- The layer's OBJECTID, the key. The TAG (parcel_id) can repeat.
  object_id bigint primary key,
  parcel_id text check (parcel_id is null or length(parcel_id) between 1 and 80),
  county_id text,
  county text,
  legal text,
  form_signedby text,
  form_comments text,
  address text,
  address_key text generated always as (lower(btrim(regexp_replace(coalesce(address, ''), '[^A-Za-z0-9]+', ' ', 'g')))) stored,
  owner_name1 text,
  owner_name2 text,
  own_address text,
  own_city text,
  own_state text,
  own_zip text,
  own_zip2 text,
  owner_occ_status text,
  outline geometry(multipolygon, 4326),
  raw jsonb not null,
  read_at timestamptz not null default now(),
  data_as_of date not null,
  source_line text not null check (length(source_line) between 10 and 300),
  last_run uuid
);
create index city_parcel_tag_idx on city_parcel (parcel_id);
create index city_parcel_address_idx on city_parcel (address_key text_pattern_ops);
create index city_parcel_outline_idx on city_parcel using gist (outline);

-- When each layer was last read completely, its "data as of" date and how many rows it holds.
create table city_source (
  layer text primary key check (layer in ('permits', 'parcels')),
  data_as_of date not null,
  last_read_at timestamptz not null,
  row_count bigint not null check (row_count >= 0),
  source_line text not null
);

revoke all on city_permit, city_parcel, city_source from public;

-- ---------- company tables ----------
create table city_refresh_run (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  layer text not null check (layer in ('permits', 'parcels')),
  started_by text not null references auth_user ("id"),
  started_at timestamptz not null default now(),
  state text not null default 'running' check (state in ('running', 'done', 'failed')),
  pages integer not null default 0 check (pages >= 0),
  rows_read integer not null default 0 check (rows_read >= 0),
  rows_new integer not null default 0 check (rows_new >= 0),
  rows_changed integer not null default 0 check (rows_changed >= 0),
  -- The place to resume from: the next row offset to ask the layer for.
  resume_offset integer not null default 0 check (resume_offset >= 0),
  -- The largest OBJECTID stored so far: a resume asks the layer for OBJECTID greater than this, so an edit between a failure and the resume cannot skip or repeat a row.
  resume_after bigint,
  data_as_of date,
  finished_at timestamptz,
  failure text check (failure is null or length(failure) <= 500),
  -- Any Owner/Admin may resume a failed run; the resumer is kept beside the starter.
  resumed_by text references auth_user ("id"),
  resumed_at timestamptz,
  unique (company_id, id)
);
-- One refresh of a layer runs at a time in a company.
create unique index city_refresh_run_one_running on city_refresh_run (company_id, layer) where state = 'running';
create index city_refresh_run_recent on city_refresh_run (company_id, layer, started_at desc);

create function city_refresh_run_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  -- The refresh functions below run as the owner and write the counters; a request writes only the start, a failure and a resume.
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin refreshes the City records' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' then
    new.started_by := app_user_id();
    new.started_at := now();
    if new.state <> 'running' or new.pages <> 0 or new.rows_read <> 0 or new.rows_new <> 0 or new.rows_changed <> 0 or new.resume_offset <> 0
       or new.finished_at is not null or new.failure is not null or new.data_as_of is not null then
      raise exception 'a refresh run starts empty and running' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.id <> old.id or new.company_id <> old.company_id or new.layer <> old.layer or new.started_by <> old.started_by or new.started_at <> old.started_at
     or new.pages <> old.pages or new.rows_read <> old.rows_read or new.rows_new <> old.rows_new or new.rows_changed <> old.rows_changed
     or new.resume_offset <> old.resume_offset or new.resume_after is distinct from old.resume_after or new.data_as_of is distinct from old.data_as_of then
    raise exception 'a request changes only the state and the failure line of a refresh run' using errcode = 'insufficient_privilege';
  end if;
  if old.state = 'done' then
    raise exception 'a finished refresh run stays as it is' using errcode = 'insufficient_privilege';
  end if;
  if not ((old.state = 'running' and new.state = 'failed') or (old.state = 'failed' and new.state = 'running') or old.state = new.state) then
    raise exception 'a refresh run goes from running to failed, and from failed back to running' using errcode = 'check_violation';
  end if;
  new.started_by := old.started_by;
  new.resumed_by := old.resumed_by;
  new.resumed_at := old.resumed_at;
  if new.state = 'running' and old.state in ('failed', 'running') then
    new.resumed_by := app_user_id();
    new.resumed_at := now();
  end if;
  new.finished_at := case when new.state = 'failed' then now() else null end;
  if new.state = 'running' then new.failure := null; end if;
  return new;
end
$$;
create trigger city_refresh_run_guard before insert or update on city_refresh_run for each row execute function city_refresh_run_guard();
create trigger city_refresh_run_no_delete before delete on city_refresh_run for each row execute function append_only();
create trigger city_refresh_run_no_truncate before truncate on city_refresh_run for each statement execute function append_only();
create trigger city_refresh_run_audit after insert or update on city_refresh_run for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on city_refresh_run for each statement execute function refuse_link_writes();
revoke all on function city_refresh_run_guard() from public;

-- A tag change: who set which tag on which permit, and when. Append-only; the latest row for a permit is the tag in force for the company.
create table city_tag_change (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  permit_number text not null check (length(permit_number) between 1 and 80),
  -- Null: the tag covers every row with the number. Set: it covers only the row at that address (permit numbers repeat across rows).
  address_key text,
  tag text not null check (tag in ('Roof', 'Roof related', 'Not roof', 'Unclear')),
  note text check (note is null or length(note) <= 300),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id)
);
create index city_tag_change_head on city_tag_change (company_id, permit_number, seq desc);

create function city_tag_change_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin changes a permit tag' using errcode = 'insufficient_privilege';
    end if;
    new.created_by := app_user_id();
    new.created_at := now();
  end if;
  return new;
end
$$;
create trigger city_tag_change_guard before insert on city_tag_change for each row execute function city_tag_change_guard();
create trigger city_tag_change_no_update before update or delete on city_tag_change for each row execute function append_only();
create trigger city_tag_change_no_truncate before truncate on city_tag_change for each statement execute function append_only();
create trigger city_tag_change_audit after insert on city_tag_change for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on city_tag_change for each statement execute function refuse_link_writes();
revoke all on function city_tag_change_guard() from public;

-- An export upload: who, when, the file's hash, what matched and what did not. The unmatched rows are kept.
create table city_export_upload (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  uploaded_by text not null references auth_user ("id"),
  uploaded_at timestamptz not null default now(),
  file_name text check (file_name is null or length(file_name) <= 200),
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  rows_in_file integer not null check (rows_in_file >= 0),
  matched integer not null check (matched >= 0),
  unmatched integer not null check (unmatched >= 0),
  has_contractor_column boolean not null,
  unmatched_rows jsonb not null default '[]',
  unique (company_id, id),
  constraint upload_counts check (matched + unmatched <= rows_in_file)
);
create index city_export_upload_recent on city_export_upload (company_id, seq desc);

create function city_export_upload_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin uploads a City export' using errcode = 'insufficient_privilege';
    end if;
    new.uploaded_by := app_user_id();
    new.uploaded_at := now();
  end if;
  return new;
end
$$;
create trigger city_export_upload_guard before insert on city_export_upload for each row execute function city_export_upload_guard();
create trigger city_export_upload_no_update before update or delete on city_export_upload for each row execute function append_only();
create trigger city_export_upload_no_truncate before truncate on city_export_upload for each statement execute function append_only();
create trigger city_export_upload_audit after insert on city_export_upload for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on city_export_upload for each statement execute function refuse_link_writes();
revoke all on function city_export_upload_guard() from public;

-- What a company's export file says about each permit number: the description and the contractor column, every line of every upload (append-only; the
-- latest non-blank value for a permit wins, and a duplicate line later in a file wins over an earlier one). A row for a permit the store does not hold yet
-- is kept and applies when a refresh brings the permit in. No request role may read its description or contractor columns (no grant on them): the views below read it for the company's own
-- rows, the contractor only for Owner/Admin. It has no audit trigger, so a contractor name never reaches audit_event.
create table city_permit_export (
  seq bigint generated always as identity primary key,
  company_id uuid not null references company (id),
  upload_id uuid not null,
  line integer not null check (line >= 1),
  permit_number text not null check (length(permit_number) between 1 and 80),
  description text check (description is null or length(description) <= 4000),
  contractor text check (contractor is null or length(contractor) <= 200),
  source text not null check (length(source) between 5 and 200),
  unique (company_id, seq),
  foreign key (company_id, upload_id) references city_export_upload (company_id, id)
);
create index city_permit_export_head on city_permit_export (company_id, permit_number, seq desc);
create function city_permit_export_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin uploads a City export' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end
$$;
create trigger city_permit_export_guard before insert on city_permit_export for each row execute function city_permit_export_guard();
create trigger city_permit_export_no_update before update or delete on city_permit_export for each row execute function append_only();
create trigger city_permit_export_no_truncate before truncate on city_permit_export for each statement execute function append_only();
create trigger refuse_link_writes before insert or update or delete on city_permit_export for each statement execute function refuse_link_writes();
revoke all on function city_permit_export_guard() from public;

alter table city_permit_export enable row level security;
alter table city_permit_export force row level security;
create policy tenant on city_permit_export using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant insert on city_permit_export to rooftec_app;
-- A request may count its rows; the description and the contractor are read only through the views.
grant select (seq, company_id, upload_id, line, permit_number, source) on city_permit_export to rooftec_app;

alter table city_refresh_run enable row level security;
alter table city_refresh_run force row level security;
create policy tenant on city_refresh_run using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
alter table city_tag_change enable row level security;
alter table city_tag_change force row level security;
create policy tenant on city_tag_change using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
alter table city_export_upload enable row level security;
alter table city_export_upload force row level security;
create policy tenant on city_export_upload using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert, update on city_refresh_run to rooftec_app;
grant select, insert on city_tag_change to rooftec_app;
-- An upload record is added by a request. A request reads its counts and hash, never the unmatched rows (they are read through city_export_upload_log,
-- Owner/Admin): the select grant is column by column.
grant insert on city_export_upload to rooftec_app;
grant select (seq, id, company_id, uploaded_by, uploaded_at, file_name, file_sha256, rows_in_file, matched, unmatched, has_contractor_column) on city_export_upload to rooftec_app;

-- ---------- the role-limited views (plan 1.4i: the database repeats the route's role filter) ----------
-- Each view lists its columns and filters its rows by the request user's active role, so a role that may not read a column has no view that
-- holds it. They run with the owner's rights (the base tables have no grant for requests). The roles are the defaults of the table in 1.4i;
-- a stored change that narrows a role is applied by the route (can()) and never widens what these views give.
--   permit facts:      Owner/Admin, Project manager, Sales, General contractor   (Crew: none; the crew phone reads the job's saved permit line)
--   parcel site:       the same four roles: address and outline only
--   parcel owner:      Owner/Admin, Project manager, Sales: the site columns, owner names on record and the owner-occupied status
--   permit private:    Owner/Admin: the facts and the contractor name
--   parcel private:    Owner/Admin: the owner columns and the owner's mailing address
create view city_permit_facts as
  select p.permit_number, p.object_id, p.permit_type, p.work_class, p.status, p.address, p.address_key, p.valuation, p.dwelling_units, p.applied_ms, p.issued_ms,
         p.finalized_ms, p.raw_dates, st_y(p.point::geometry) as lat, st_x(p.point::geometry) as lon,
         d.description, d.source as description_source, p.read_at, p.data_as_of, p.source_line
    from city_permit p
    left join lateral (
      select e.description, e.source from city_permit_export e
       where e.company_id = (select app_company_id()) and e.permit_number = p.permit_number and e.description is not null
       order by e.seq desc limit 1) d on true
   where is_active_member((select app_company_id()), array['owner_admin', 'project_manager', 'estimator', 'general_contractor']::member_role[]);

create view city_permit_private as
  select p.permit_number, p.object_id, p.permit_type, p.work_class, p.status, p.address, p.address_key, p.valuation, p.dwelling_units, p.applied_ms, p.issued_ms,
         p.finalized_ms, p.raw_dates, st_y(p.point::geometry) as lat, st_x(p.point::geometry) as lon,
         d.description, d.source as description_source, p.read_at, p.data_as_of, p.source_line,
         coalesce(p.contractor_name, c.contractor) as contractor_name
    from city_permit p
    left join lateral (
      select e.description, e.source from city_permit_export e
       where e.company_id = (select app_company_id()) and e.permit_number = p.permit_number and e.description is not null
       order by e.seq desc limit 1) d on true
    left join lateral (
      select e.contractor from city_permit_export e
       where e.company_id = (select app_company_id()) and e.permit_number = p.permit_number and e.contractor is not null
       order by e.seq desc limit 1) c on true
   where is_active_member((select app_company_id()), array['owner_admin']::member_role[]);

-- The company's upload log, for Owner/Admin: who, when, the hash, what matched and the unmatched rows (permit number and description; the contractor
-- column is never kept here).
create view city_export_upload_log as
  select seq, id, company_id, uploaded_by, uploaded_at, file_name, file_sha256, rows_in_file, matched, unmatched, has_contractor_column, unmatched_rows
    from city_export_upload
   where company_id = (select app_company_id()) and is_active_member((select app_company_id()), array['owner_admin']::member_role[]);

create view city_parcel_site as
  select object_id, parcel_id, address, address_key, st_asgeojson(outline, 6) as outline, read_at, data_as_of, source_line
    from city_parcel
   where is_active_member((select app_company_id()), array['owner_admin', 'project_manager', 'estimator', 'general_contractor']::member_role[]);

create view city_parcel_owner as
  select object_id, parcel_id, address, address_key, st_asgeojson(outline, 6) as outline, read_at, data_as_of, source_line,
         owner_name1, owner_name2, owner_occ_status
    from city_parcel
   where is_active_member((select app_company_id()), array['owner_admin', 'project_manager', 'estimator']::member_role[]);

create view city_parcel_private as
  select object_id, parcel_id, address, address_key, st_asgeojson(outline, 6) as outline, read_at, data_as_of, source_line,
         owner_name1, owner_name2, owner_occ_status, own_address, own_city, own_state, own_zip, own_zip2
    from city_parcel
   where is_active_member((select app_company_id()), array['owner_admin']::member_role[]);

-- The stores' size and freshness, for the Data sources pane (Owner/Admin).
create view city_store_status as
  select s.layer, s.data_as_of, s.last_read_at, s.row_count, s.source_line,
         case s.layer when 'permits' then (select count(*) from city_permit) else (select count(*) from city_parcel) end as stored_rows
    from city_source s
   where is_active_member((select app_company_id()), array['owner_admin']::member_role[]);

-- The company's export lines with their description and contractor, for Owner/Admin (the company's record export reads them here).
create view city_permit_export_log as
  select seq, company_id, upload_id, line, permit_number, description, contractor, source
    from city_permit_export
   where company_id = (select app_company_id()) and is_active_member((select app_company_id()), array['owner_admin']::member_role[]);

grant select on city_permit_export_log to rooftec_app;
grant select on city_permit_facts, city_permit_private, city_parcel_site, city_parcel_owner, city_parcel_private, city_store_status, city_export_upload_log to rooftec_app;

-- ---------- the two writes to the shared stores ----------
-- Each checks the caller is an active Owner/Admin of the company the signed request context names. A page also checks that the run is the
-- caller's own, still running and of the right layer, so a store changes only inside a refresh a person started and is still following.
create function city_check_run(p_run uuid, p_layer text) returns uuid
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v_company uuid := (select app_company_id());
begin
  if not is_active_member(v_company, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin refreshes the City records' using errcode = 'insufficient_privilege';
  end if;
  perform 1 from city_refresh_run r
   where r.id = p_run and r.company_id = v_company and coalesce(r.resumed_by, r.started_by) = app_user_id() and r.layer = p_layer and r.state = 'running' for update;
  if not found then
    raise exception 'this refresh run is not yours, not running, or for another layer' using errcode = 'insufficient_privilege';
  end if;
  return v_company;
end
$$;
revoke all on function city_check_run(uuid, text) from public;

create function city_finish_page(p_run uuid, p_layer text, p_read integer, p_new integer, p_changed integer, p_next integer, p_last bigint, p_done boolean, p_as_of date) returns void
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v_line text := format('City of Sioux Falls %s layer, read %s', case p_layer when 'permits' then 'Building Permits' else 'parcel' end, to_char(now(), 'YYYY-MM-DD'));
begin
  update city_refresh_run
     set pages = pages + 1, rows_read = rows_read + p_read, rows_new = rows_new + p_new, rows_changed = rows_changed + p_changed,
         resume_offset = p_next, resume_after = greatest(coalesce(resume_after, p_last), coalesce(p_last, resume_after)), data_as_of = p_as_of, state = case when p_done then 'done' else state end,
         finished_at = case when p_done then now() else null end
   where id = p_run;
  if p_done then
    -- This run has read the whole layer (every page, across any resumes): a row no page of this run saw has left the layer. A failed or partial run never gets here.
    if (select rows_read from city_refresh_run where id = p_run) > 0 then
      if p_layer = 'permits' then
        delete from city_permit where last_run is distinct from p_run;
      else
        delete from city_parcel where last_run is distinct from p_run;
      end if;
    end if;
    insert into city_source (layer, data_as_of, last_read_at, row_count, source_line)
    values (p_layer, p_as_of, now(), case p_layer when 'permits' then (select count(*) from city_permit) else (select count(*) from city_parcel) end, v_line)
    on conflict (layer) do update set data_as_of = excluded.data_as_of, last_read_at = excluded.last_read_at, row_count = excluded.row_count, source_line = excluded.source_line;
  end if;
end
$$;
revoke all on function city_finish_page(uuid, text, integer, integer, integer, integer, bigint, boolean, date) from public;

-- One page of permits, an update by key: the same page twice gives the same rows.
create function city_store_permit_page(p_run uuid, p_rows jsonb, p_next integer, p_done boolean, p_as_of date) returns table (rows_new integer, rows_changed integer)
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  n_new integer;
  n_changed integer;
begin
  perform city_check_run(p_run, 'permits');
  with src as (
    select distinct on (x.object_id) x.*
      from jsonb_to_recordset(p_rows) as x (permit_number text, object_id bigint, dwelling_units numeric, permit_type text, work_class text, status text, address text, contractor_name text,
                                            valuation numeric, applied_ms bigint, issued_ms bigint, finalized_ms bigint, raw_dates jsonb,
                                            lon double precision, lat double precision, raw jsonb)
     where x.object_id is not null
     order by x.object_id
  ), stamp as (
    -- A row the layer still holds and that has not changed is stamped as seen by this run.
    update city_permit t set last_run = p_run from src s where t.object_id = s.object_id and t.raw = s.raw
    returning t.object_id
  ), up as (
    insert into city_permit as t (permit_number, object_id, dwelling_units, permit_type, work_class, status, address, contractor_name, valuation, applied_ms, issued_ms, finalized_ms,
                                  raw_dates, point, raw, read_at, data_as_of, source_line, last_run)
    select permit_number, object_id, dwelling_units, permit_type, work_class, status, address, contractor_name, valuation, applied_ms, issued_ms, finalized_ms,
           coalesce(raw_dates, '{}'::jsonb), case when lon is not null and lat is not null then st_setsrid(st_makepoint(lon, lat), 4326)::geography end,
           raw, now(), p_as_of, format('City of Sioux Falls Building Permits layer, read %s', to_char(now(), 'YYYY-MM-DD')), p_run
      from src
    on conflict (object_id) do update
       set permit_number = excluded.permit_number, dwelling_units = excluded.dwelling_units, permit_type = excluded.permit_type, work_class = excluded.work_class, status = excluded.status, address = excluded.address,
           contractor_name = excluded.contractor_name, valuation = excluded.valuation, applied_ms = excluded.applied_ms, issued_ms = excluded.issued_ms,
           finalized_ms = excluded.finalized_ms, raw_dates = excluded.raw_dates, point = excluded.point, raw = excluded.raw,
           read_at = excluded.read_at, data_as_of = excluded.data_as_of, source_line = excluded.source_line, last_run = p_run
     where t.raw is distinct from excluded.raw
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted)::integer, count(*) filter (where not inserted)::integer into n_new, n_changed from up;
  perform city_finish_page(p_run, 'permits', coalesce(jsonb_array_length(p_rows), 0), n_new, n_changed, p_next, (select max((x ->> 'object_id')::bigint) from jsonb_array_elements(p_rows) x), p_done, p_as_of);
  return query select n_new, n_changed;
end
$$;

-- One page of parcels, the same way. The outline arrives as GeoJSON text.
create function city_store_parcel_page(p_run uuid, p_rows jsonb, p_next integer, p_done boolean, p_as_of date) returns table (rows_new integer, rows_changed integer)
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  n_new integer;
  n_changed integer;
begin
  perform city_check_run(p_run, 'parcels');
  with src as (
    select distinct on (x.object_id) x.*
      from jsonb_to_recordset(p_rows) as x (parcel_id text, object_id bigint, county_id text, county text, legal text, form_signedby text, form_comments text, address text, owner_name1 text, owner_name2 text, own_address text, own_city text, own_state text,
                                            own_zip text, own_zip2 text, owner_occ_status text, outline text, raw jsonb)
     where x.object_id is not null
     order by x.object_id
  ), stamp as (
    update city_parcel t set last_run = p_run from src s where t.object_id = s.object_id and t.raw = s.raw
    returning t.object_id
  ), up as (
    insert into city_parcel as t (parcel_id, object_id, county_id, county, legal, form_signedby, form_comments, address, owner_name1, owner_name2, own_address, own_city, own_state, own_zip, own_zip2, owner_occ_status,
                                  outline, raw, read_at, data_as_of, source_line, last_run)
    select parcel_id, object_id, county_id, county, legal, form_signedby, form_comments, address, owner_name1, owner_name2, own_address, own_city, own_state, own_zip, own_zip2, owner_occ_status,
           case when outline is not null then st_multi(st_setsrid(st_geomfromgeojson(outline), 4326)) end,
           raw, now(), p_as_of, format('City of Sioux Falls parcel layer, read %s', to_char(now(), 'YYYY-MM-DD')), p_run
      from src
    on conflict (object_id) do update
       set parcel_id = excluded.parcel_id, county_id = excluded.county_id, county = excluded.county, legal = excluded.legal, form_signedby = excluded.form_signedby,
           form_comments = excluded.form_comments, address = excluded.address, owner_name1 = excluded.owner_name1, owner_name2 = excluded.owner_name2, own_address = excluded.own_address,
           own_city = excluded.own_city, own_state = excluded.own_state, own_zip = excluded.own_zip, own_zip2 = excluded.own_zip2,
           owner_occ_status = excluded.owner_occ_status, outline = excluded.outline, raw = excluded.raw, read_at = excluded.read_at,
           data_as_of = excluded.data_as_of, source_line = excluded.source_line, last_run = p_run
     where t.raw is distinct from excluded.raw
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted)::integer, count(*) filter (where not inserted)::integer into n_new, n_changed from up;
  perform city_finish_page(p_run, 'parcels', coalesce(jsonb_array_length(p_rows), 0), n_new, n_changed, p_next, (select max((x ->> 'object_id')::bigint) from jsonb_array_elements(p_rows) x), p_done, p_as_of);
  return query select n_new, n_changed;
end
$$;

revoke all on function city_store_permit_page(uuid, jsonb, integer, boolean, date), city_store_parcel_page(uuid, jsonb, integer, boolean, date) from public;
grant execute on function city_store_permit_page(uuid, jsonb, integer, boolean, date), city_store_parcel_page(uuid, jsonb, integer, boolean, date) to rooftec_app;
