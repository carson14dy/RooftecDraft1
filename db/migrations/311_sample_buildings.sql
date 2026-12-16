-- 311: sample buildings (docs/briefs/sample2-culdesac.md, B1). 310 is merged and frozen; every change to it is here.
--   * building_index.sample: set at insert from the transaction-local setting rooftec_sample.add (forced) and never changed after (the 310 pattern).
--     The source check gains 'sample', and a row is source 'sample' exactly when it is a sample, so a sample row can never pass as a real source.
--   * inheritance: a property inserted on a sample building (building_id names one) is a sample, and a project on a sample property is a sample,
--     in addition to the 310 rule (the setting). A lead made on a Sample Court pin with no header is therefore a sample.
--   * the real import (server/buildings/import.ts) never updates a sample row and its gone sweep skips them (code, not here).
--   * sample_purge() seeds from the catalog, so it also takes the sample building_index rows. A sample building belongs to the company that added it (sample_company_id, below), yet another company can still come to hold a property or a canvass row on it, so a building another
--     company still holds a property or a canvass row on is left standing (never another company's records), and goes with the last remover.
--     The canvass rows and sample properties of the caller's company on a removed building go with it as foreign-key descendants.
--   * sample_company_id (building_index and storm_report, which have no company_id): the company that added the sample row, set at insert from the
--     transaction-local setting rooftec_sample.company (a sample row with no company is refused, RT409 sample_company_missing; a real row never has one) and
--     never changed after. Every company has its own sample buildings and storm (the server keys them by company), the readers show a company only its own, and
--     sample_purge() takes only the caller's. Sample storm rows 310 wrote before this column had no company and cannot be attributed: this migration deletes them
--     (nothing references storm_report), and the next Add makes them again.
-- sample_purge() is rewritten whole with its seeds read from the catalog (any public table with a boolean `sample` column is a root); search path and grants are kept (checked in tests).

-- ---------- the tag ----------
alter table building_index add column sample boolean not null default false;
alter table building_index drop constraint building_index_source_check;
alter table building_index add constraint building_index_source_check check (source in ('usa_structures', 'sample'));
alter table building_index add constraint building_index_sample_source check ((source = 'sample') = sample);

-- ---------- the company of a sample building or storm ----------
-- A sample row of the two installation-wide stores belongs to one company: sample_company_id is set (forced) from rooftec_sample.company when the row is a
-- sample (rooftec_sample.add on), and is null for a real row. The setting reads '' on a pooled connection after an earlier transaction: that is missing too.
-- Sample storm rows from 310 had no company: they go, so the constraint below can hold from the start.
delete from storm_report where sample;
alter table building_index add column sample_company_id uuid references company (id);
alter table storm_report add column sample_company_id uuid references company (id);
alter table building_index add constraint building_index_sample_company check (sample = (sample_company_id is not null));
alter table storm_report add constraint storm_report_sample_company check (sample = (sample_company_id is not null));
create index building_index_sample_company_idx on building_index (sample_company_id) where sample_company_id is not null;
create index storm_report_sample_company_idx on storm_report (sample_company_id) where sample_company_id is not null;

create function sample_scope_tag() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v_company uuid;
begin
  new.sample := coalesce(current_setting('rooftec_sample.add', true), '') = 'on';
  if new.sample then
    v_company := nullif(current_setting('rooftec_sample.company', true), '')::uuid;
    if v_company is null then
      raise exception 'sample_company_missing: a sample % needs the company that adds it (rooftec_sample.company)', replace(tg_table_name, '_', ' ') using errcode = 'RT409';
    end if;
    new.sample_company_id := v_company;
  else
    new.sample_company_id := null;
  end if;
  return new;
end
$$;

create function sample_company_fixed() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  raise exception 'sample_fixed: a sample record''s company never changes' using errcode = 'RT409';
end
$$;

create trigger building_index_00_sample_tag before insert on building_index for each row execute function sample_scope_tag();
create trigger building_index_sample_fixed before update on building_index for each row when (old.sample is distinct from new.sample) execute function sample_fixed();
create trigger building_index_sample_company_fixed before update on building_index for each row when (old.sample_company_id is distinct from new.sample_company_id) execute function sample_company_fixed();
drop trigger storm_report_00_sample_tag on storm_report;
create trigger storm_report_00_sample_tag before insert on storm_report for each row execute function sample_scope_tag();
create trigger storm_report_sample_company_fixed before update on storm_report for each row when (old.sample_company_id is distinct from new.sample_company_id) execute function sample_company_fixed();

-- ---------- inheritance ----------
create function property_sample_tag() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  new.sample := coalesce(current_setting('rooftec_sample.add', true), '') = 'on'
    or (new.building_id is not null and exists (select 1 from building_index b where b.id = new.building_id and b.sample));
  return new;
end
$$;
drop trigger property_00_sample_tag on property;
create trigger property_00_sample_tag before insert on property for each row execute function property_sample_tag();

create function project_sample_tag() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  new.sample := coalesce(current_setting('rooftec_sample.add', true), '') = 'on'
    or exists (select 1 from property p where p.id = new.property_id and p.sample);
  return new;
end
$$;
drop trigger project_00_sample_tag on project;
create trigger project_00_sample_tag before insert on project for each row execute function project_sample_tag();

-- ---------- sample_purge ----------
-- 310's function with its seeds read from the catalog (every public table with a boolean `sample` column is a root; building_index is one now), rewritten
-- whole. CREATE OR REPLACE keeps its owner, SECURITY DEFINER, pinned search path and grants; they are set again below and checked in the tests.
create or replace function sample_purge() returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  v_company uuid := app_company_id();
  v_roots text[];
  v_gen integer := 0;
  v_added bigint;
  v_n bigint;
  v_id text;
  v_label text;
  v_sql text;
  v_counts jsonb;
  v_blobs jsonb;
  v_audit bigint;
  rec record;
begin
  if v_company is null or app_link_id() is not null then
    raise exception 'removing the sample job needs a signed-in member' using errcode = 'insufficient_privilege';
  end if;
  drop table if exists pg_temp.sample_doomed;
  drop table if exists pg_temp.sample_fk;
  create temp table sample_doomed (tbl text not null, row_id tid not null, rid text, gen integer not null, primary key (tbl, row_id)) on commit drop;
  -- Every foreign key of the public schema, read from the catalog: child table, parent table and the join on their columns.
  create temp table sample_fk on commit drop as
    select cc.relname::text as child, pc.relname::text as parent,
           (select string_agg(format('ch.%I = pa.%I', a1.attname, a2.attname), ' and ' order by k.ord)
              from unnest(c.conkey, c.confkey) with ordinality as k (ck, pk, ord)
              join pg_attribute a1 on a1.attrelid = c.conrelid and a1.attnum = k.ck
              join pg_attribute a2 on a2.attrelid = c.confrelid and a2.attnum = k.pk) as cond
      from pg_constraint c
      join pg_class cc on cc.oid = c.conrelid
      join pg_class pc on pc.oid = c.confrelid
     where c.contype = 'f' and c.conparentid = 0 and cc.relnamespace = 'public'::regnamespace and pc.relnamespace = 'public'::regnamespace;

  -- The roots, read from the catalog: every public table with a boolean column named sample (a later migration adds one to its table and needs no
  -- change here). Rows with sample = true: this company's by company_id when the table has one, else by sample_company_id (building_index, storm_report). A sample building another company holds a property or a canvass row on stays standing until that company removes theirs.
  select coalesce(array_agg(c.relname::text order by c.relname), '{}') into v_roots
    from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'sample' and not a.attisdropped and a.atttypid = 'boolean'::regtype
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r';
  for rec in select r.t from unnest(v_roots) as r (t) loop
    execute format('insert into sample_doomed select %L, x.ctid, %s, 0 from %I x where x.sample%s%s', rec.t,
      case when exists (select 1 from pg_attribute a where a.attrelid = format('public.%I', rec.t)::regclass and a.attname = 'id' and not a.attisdropped) then 'x.id::text' else 'null' end,
      rec.t,
      case when exists (select 1 from pg_attribute a where a.attrelid = format('public.%I', rec.t)::regclass and a.attname = 'company_id' and not a.attisdropped) then format(' and x.company_id = %L', v_company)
           when exists (select 1 from pg_attribute a where a.attrelid = format('public.%I', rec.t)::regclass and a.attname = 'sample_company_id' and not a.attisdropped) then format(' and x.sample_company_id = %L', v_company)
           else '' end,
      case when rec.t = 'building_index' then format(' and not exists (select 1 from property p where p.building_id = x.id and p.company_id <> %L) and not exists (select 1 from canvass_event e where e.building_id = x.id and e.company_id <> %L)', v_company, v_company) else '' end);
  end loop;

  -- Their descendants, one generation per pass.
  loop
    v_added := 0;
    for rec in select f.child, f.parent, f.cond from sample_fk f where f.parent in (select d.tbl from sample_doomed d where d.gen = v_gen group by d.tbl) loop
      v_sql := format('insert into sample_doomed (tbl, row_id, rid, gen) select %L, ch.ctid, %s, %s from %I ch join %I pa on %s join sample_doomed d on d.tbl = %L and d.row_id = pa.ctid and d.gen = %s on conflict do nothing',
        rec.child, case when exists (select 1 from pg_attribute a where a.attrelid = format('public.%I', rec.child)::regclass and a.attname = 'id' and not a.attisdropped) then 'ch.id::text' else 'null' end,
        v_gen + 1, rec.child, rec.parent, rec.cond, rec.parent, v_gen);
      execute v_sql;
      get diagnostics v_n = row_count;
      v_added := v_added + v_n;
    end loop;
    -- References that carry no foreign key (a table name and an id in two columns, or a bare project id) are followed too, so a doomed
    -- row never leaves a record about itself behind: evidence (subject_table, subject_id), notification (subject_table, subject_id)
    -- and index_action (project_id). These are the three public tables whose uuid or text columns name another table's row without a
    -- foreign key and which the sample job's requests write.
    insert into sample_doomed select 'evidence', ch.ctid, ch.id::text, v_gen + 1
      from evidence ch join sample_doomed d on d.gen = v_gen and d.tbl = ch.subject_table and d.rid = ch.subject_id
      where ch.company_id = v_company on conflict do nothing;
    get diagnostics v_n = row_count;
    v_added := v_added + v_n;
    insert into sample_doomed select 'notification', ch.ctid, ch.id::text, v_gen + 1
      from notification ch join sample_doomed d on d.gen = v_gen and d.tbl = ch.subject_table and d.rid = ch.subject_id::text
      where ch.company_id = v_company on conflict do nothing;
    get diagnostics v_n = row_count;
    v_added := v_added + v_n;
    insert into sample_doomed select 'index_action', ch.ctid, ch.id::text, v_gen + 1
      from index_action ch join sample_doomed d on d.gen = v_gen and d.tbl = 'project' and d.rid = ch.project_id::text
      where ch.company_id = v_company on conflict do nothing;
    get diagnostics v_n = row_count;
    v_added := v_added + v_n;
    exit when v_added = 0;
    v_gen := v_gen + 1;
  end loop;

  -- Refuse when a real root record is in the set, or is referenced by a record in it: the removal never touches a real job.
  -- The message names the blocking real record in plain words (a job by its job number, a contact by its name, a property by its address).
  for rec in select r.t from unnest(v_roots) as r (t) loop
    execute format('select r.id::text, %s from %I r join sample_doomed d on d.tbl = %L and d.row_id = r.ctid where not r.sample limit 1',
      case rec.t when 'project' then $q$'job ' || r.job_number$q$ when 'contact' then 'r.name' when 'property' then 'r.address_line' when 'storm_report' then $q$coalesce(r.place, 'a report')$q$ else $q$coalesce(to_jsonb(r)->>'id', 'a row')$q$ end,
      rec.t, rec.t) into v_id, v_label;
    if v_id is not null then
      raise exception 'sample_purge_refused: A real % (%) is %; delete or move it first.',
        case rec.t when 'project' then 'job' else replace(rec.t, '_', ' ') end, v_label,
        case rec.t when 'project' then 'on the sample property' else 'tied to the sample job' end using errcode = 'RT409';
    end if;
  end loop;
  for rec in select f.child, f.parent, f.cond from sample_fk f where f.parent = any (v_roots) and exists (select 1 from sample_doomed d where d.tbl = f.child) loop
    execute format('select pa.id::text, %s from %I ch join sample_doomed d on d.tbl = %L and d.row_id = ch.ctid join %I pa on %s where not pa.sample limit 1',
      case rec.parent when 'project' then $q$'job ' || pa.job_number$q$ when 'contact' then 'pa.name' when 'property' then 'pa.address_line' when 'storm_report' then $q$coalesce(pa.place, 'a report')$q$ else $q$coalesce(to_jsonb(pa)->>'id', 'a row')$q$ end,
      rec.child, rec.child, rec.parent, rec.cond) into v_id, v_label;
    if v_id is not null then
      raise exception 'sample_purge_refused: %; delete or move it first.',
        case rec.parent
          when 'project' then format('A sample record (%s) is on a real job (%s)', replace(rec.child, '_', ' '), v_label)
          when 'contact' then format('A real contact (%s) is on the sample job', v_label)
          when 'property' then format('A sample record (%s) is on a real property (%s)', replace(rec.child, '_', ' '), v_label)
          when 'storm_report' then format('A sample record (%s) points at a real storm report (%s)', replace(rec.child, '_', ' '), v_label)
          else format('A sample record (%s) points at a real %s (%s)', replace(rec.child, '_', ' '), replace(rec.parent, '_', ' '), v_label)
        end using errcode = 'RT409';
    end if;
  end loop;

  if not exists (select 1 from sample_doomed) then
    return jsonb_build_object('counts', '{}'::jsonb, 'blobs', '[]'::jsonb, 'audit_rows', 0);
  end if;

  -- The files the doomed rows name (the server deletes each one nothing else still names).
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('company_id', b.company_id, 'sha256', b.sha256, 'blob_key', b.blob_key, 'area_id', b.area_id))), '[]'::jsonb) into v_blobs
    from (select x.company_id, x.sha256, x.blob_key, x.area_id from photo x join sample_doomed d on d.tbl = 'photo' and d.row_id = x.ctid where x.blob_key is not null
          union select x.company_id, x.sha256, x.blob_key, x.area_id from job_document x join sample_doomed d on d.tbl = 'job_document' and d.row_id = x.ctid
          union select x.company_id, x.sha256, x.blob_key, x.area_id from job_model_file x join sample_doomed d on d.tbl = 'job_model_file' and d.row_id = x.ctid
          union select x.company_id, x.sha256, x.blob_key, x.area_id from studio_import x join sample_doomed d on d.tbl = 'studio_import' and d.row_id = x.ctid) b;

  -- One statement: foreign keys are checked when it ends, so the cycles between this schema's tables need no deletion order.
  perform set_config('rooftec_sample.purge', 'on', true);
  select 'with ' || string_agg(format('d%s as (delete from %I x using sample_doomed d where d.tbl = %L and d.row_id = x.ctid returning 1)', t.n, t.tbl, t.tbl), ', ' order by t.n)
         || ' select jsonb_build_object(' || string_agg(format('%L, (select count(*) from d%s)', t.tbl, t.n), ', ' order by t.n) || ')'
    into v_sql
    from (select d.tbl, row_number() over (order by d.tbl) as n from sample_doomed d group by d.tbl) t;
  execute v_sql into v_counts;

  -- The audit rows that record the deleted rows (and the delete rows this statement just wrote) hold only fictional events.
  delete from audit_event a using sample_doomed d where a.company_id = v_company and d.rid is not null and a.table_name = d.tbl and a.record_id = d.rid;
  get diagnostics v_audit = row_count;
  perform set_config('rooftec_sample.purge', 'off', true);

  insert into audit_event (company_id, actor_user_id, action, table_name, record_id, before, after)
    values (v_company, app_user_id(), 'delete', 'sample_job', v_company::text, jsonb_build_object('counts', v_counts, 'audit_rows', v_audit), null);
  return jsonb_build_object('counts', v_counts, 'blobs', v_blobs, 'audit_rows', v_audit);
end
$$;
revoke all on function sample_purge() from public;
grant execute on function sample_purge() to rooftec_app;
