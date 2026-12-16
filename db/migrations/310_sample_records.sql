-- 310: sample records (docs/briefs/sample2-missoula-job.md, T1).
-- Carson, 2026-12-15: a plainly labelled SAMPLE job (a Missoula house) so every screen can be tried without a real customer, and a Remove
-- that deletes every sample record and nothing else.
--   * sample: a boolean on the four root tables (project, property, contact, storm_report). A BEFORE INSERT trigger sets it from the
--     transaction-local setting rooftec_sample.add (forced: a supplied value is ignored). A BEFORE UPDATE trigger refuses any change of it, so a
--     real record can never be turned into a sample and then removed. Every other sample record hangs off a root by foreign key.
--   * job numbers: a sample project takes max(sample number) + 1 in its company, from 90001, under an advisory lock. The real counter
--     (job_counter, 040) is never touched, so the real sequence has no gap and no table is added (nothing for the export list).
--   * sample_purge(): the one way sample records are deleted. SECURITY DEFINER, executable by rooftec_app only (the 074 pattern); the app
--     role still has no DELETE. It collects the sample roots, walks every foreign key in pg_constraint to their descendants, refuses
--     (RT409 sample_purge_refused) when a real root record is in that set or is referenced by it, deletes the set in ONE statement
--     (foreign keys are checked at its end, so the table cycles of this schema need no order), removes the audit rows that record the
--     deleted rows (choice: they hold only fictional events), writes one audit row for the removal and returns the blob keys.
--   * the deletion bypass: append_only() (001), append_only_unless_purge() (074) and the five guards that refuse a DELETE
--     (estimate_version_guard, agreement_guard, agreement_signature_guard, delivery_guard, signed_link_guard) let a DELETE through
--     only while the transaction-local flag rooftec_sample.purge is on AND the statement does not run as rooftec_app. The flag is set
--     only by sample_purge(), whose owner rights are the only way to reach it: the app role has no DELETE of its own.
--   * nothing leaves the app: sample_no_send() refuses (RT409 sample_no_send) a delivery row that is not a draft (an insert at queued or
--     beyond, or an update that moves its status past draft: queued, handed, sent), a link and a review request when the job is a sample.
--     A DRAFT delivery is only a stored paper that nothing has handed to anyone (the receipt that follows a recorded payment, an invoice, a
--     reminder, a change order, a warranty), so it may be created: a sample job can then record payments and prepare its papers. A review
--     request has no draft state (its insert names the person who sends it, handed_to), so it stays refused. A delivery carries every
--     notice and payment paper, so no separate payment-link table exists to guard.
-- Every function that is rewritten is rewritten from its stored definition (the 112 pattern), each edit counted.

-- ---------- the tag ----------
alter table project add column sample boolean not null default false;
alter table property add column sample boolean not null default false;
alter table contact add column sample boolean not null default false;
alter table storm_report add column sample boolean not null default false;

create function sample_tag() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  new.sample := coalesce(current_setting('rooftec_sample.add', true), '') = 'on';
  return new;
end
$$;

create function sample_fixed() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  raise exception 'sample_fixed: a record''s sample tag never changes' using errcode = 'RT409';
end
$$;

-- "00" sorts before every other trigger name (job_number, 040), so the tag is set before anything reads it.
create trigger project_00_sample_tag before insert on project for each row execute function sample_tag();
create trigger property_00_sample_tag before insert on property for each row execute function sample_tag();
create trigger contact_00_sample_tag before insert on contact for each row execute function sample_tag();
create trigger storm_report_00_sample_tag before insert on storm_report for each row execute function sample_tag();
create trigger project_sample_fixed before update on project for each row when (old.sample is distinct from new.sample) execute function sample_fixed();
create trigger property_sample_fixed before update on property for each row when (old.sample is distinct from new.sample) execute function sample_fixed();
create trigger contact_sample_fixed before update on contact for each row when (old.sample is distinct from new.sample) execute function sample_fixed();
create trigger storm_report_sample_fixed before update on storm_report for each row when (old.sample is distinct from new.sample) execute function sample_fixed();

-- ---------- job numbers ----------
-- 040's function, unchanged for a real job. project_job_number_fixed (040) still holds: a number never changes after the insert.
create or replace function project_take_job_number() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
  as $$
begin
  if new.sample then
    perform pg_advisory_xact_lock(hashtextextended('sample_job_number:' || new.company_id::text, 0));
    select coalesce(max(p.job_number), 90000) + 1 into new.job_number from project p where p.company_id = new.company_id and p.sample;
    return new;
  end if;
  insert into job_counter as c (company_id, last_number) values (new.company_id, 1001)
    on conflict (company_id) do update set last_number = c.last_number + 1, updated_at = now()
    returning c.last_number into new.job_number;
  return new;
end
$$;

-- ---------- the deletion bypass ----------
create or replace function append_only() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if tg_op = 'DELETE' and coalesce(current_setting('rooftec_sample.purge', true), '') = 'on' and current_user <> 'rooftec_app' then
    return old;
  end if;
  raise exception '% is append-only: corrections arrive as new rows (invariant 5)', tg_table_name
    using errcode = 'insufficient_privilege';
end
$$;

create or replace function append_only_unless_purge() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if tg_op = 'DELETE' and coalesce(current_setting('rooftec_sample.purge', true), '') = 'on' and current_user <> 'rooftec_app' then
    return old;
  end if;
  if tg_op = 'DELETE'
     and nullif(current_setting('rooftec_purge.project', true), '') = old.project_id::text
     and exists (select 1 from project p where p.id = old.project_id and p.company_id = old.company_id and p.deleted_at is not null) then
    return old;
  end if;
  raise exception '% is append-only: corrections arrive as new rows (invariant 5)', tg_table_name
    using errcode = 'insufficient_privilege';
end
$$;

create function sample_sub(p_fn regprocedure, p_from text, p_to text, p_expected integer default 1) returns void
  language plpgsql
  as $$
declare
  def text := pg_get_functiondef(p_fn);
  n integer := (length(def) - length(replace(def, p_from, ''))) / length(p_from);
begin
  if n <> p_expected then
    raise exception 'sample_sub: % matches % place(s), expected %: %', p_fn, n, p_expected, p_from;
  end if;
  execute replace(def, p_from, p_to);
end
$$;

-- The five guards that refuse a DELETE with their own words: the same one-line way through, ahead of the refusal.
select sample_sub(f::regprocedure,
  E'  if tg_op = ''DELETE'' then\n    raise exception',
  E'  if tg_op = ''DELETE'' and coalesce(current_setting(''rooftec_sample.purge'', true), '''') = ''on'' and current_user <> ''rooftec_app'' then\n    return old;\n  end if;\n  if tg_op = ''DELETE'' then\n    raise exception')
  from unnest(array['estimate_version_guard()', 'agreement_guard()', 'agreement_signature_guard()', 'delivery_guard()', 'signed_link_guard()']) as f;
drop function sample_sub(regprocedure, text, text, integer);

-- ---------- nothing leaves the app ----------
create function sample_no_send() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if tg_table_name = 'delivery' then
    -- Only a row past draft is a send: a draft (inserted, or an update that leaves the status alone) hands nothing to anyone.
    if new.status = 'draft' or (tg_op = 'UPDATE' and new.status is not distinct from old.status) then
      return new;
    end if;
  end if;
  if exists (select 1 from project p where p.company_id = new.company_id and p.id = new.project_id and p.sample) then
    raise exception 'sample_no_send: This is a sample job. Nothing for a sample job leaves the app.' using errcode = 'RT409';
  end if;
  return new;
end
$$;
-- "a00" sorts before every other trigger name on these tables, so the sample refusal is the one a person reads.
create trigger a00_sample_no_send before insert or update on delivery for each row execute function sample_no_send();
create trigger a00_sample_no_send before insert on signed_link for each row execute function sample_no_send();
create trigger a00_sample_no_send before insert on review_request for each row execute function sample_no_send();

-- ---------- sample_purge ----------
create function sample_purge() returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  v_company uuid := app_company_id();
  v_roots constant text[] := array['project', 'property', 'contact', 'storm_report'];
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

  -- The roots: this company's sample rows, and the sample storm reports (installation-wide: they carry no company).
  insert into sample_doomed select 'project', ctid, id::text, 0 from project where sample and company_id = v_company;
  insert into sample_doomed select 'property', ctid, id::text, 0 from property where sample and company_id = v_company;
  insert into sample_doomed select 'contact', ctid, id::text, 0 from contact where sample and company_id = v_company;
  insert into sample_doomed select 'storm_report', ctid, id::text, 0 from storm_report where sample;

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
      case rec.t when 'project' then $q$'job ' || r.job_number$q$ when 'contact' then 'r.name' when 'property' then 'r.address_line' else $q$coalesce(r.place, 'a report')$q$ end,
      rec.t, rec.t) into v_id, v_label;
    if v_id is not null then
      raise exception 'sample_purge_refused: A real % (%) is %; delete or move it first.',
        case rec.t when 'project' then 'job' when 'storm_report' then 'storm report' else rec.t end, v_label,
        case rec.t when 'project' then 'on the sample property' else 'tied to the sample job' end using errcode = 'RT409';
    end if;
  end loop;
  for rec in select f.child, f.parent, f.cond from sample_fk f where f.parent = any (v_roots) and exists (select 1 from sample_doomed d where d.tbl = f.child) loop
    execute format('select pa.id::text, %s from %I ch join sample_doomed d on d.tbl = %L and d.row_id = ch.ctid join %I pa on %s where not pa.sample limit 1',
      case rec.parent when 'project' then $q$'job ' || pa.job_number$q$ when 'contact' then 'pa.name' when 'property' then 'pa.address_line' else $q$coalesce(pa.place, 'a report')$q$ end,
      rec.child, rec.child, rec.parent, rec.cond) into v_id, v_label;
    if v_id is not null then
      raise exception 'sample_purge_refused: %; delete or move it first.',
        case rec.parent
          when 'project' then format('A sample record (%s) is on a real job (%s)', replace(rec.child, '_', ' '), v_label)
          when 'contact' then format('A real contact (%s) is on the sample job', v_label)
          when 'property' then format('A sample record (%s) is on a real property (%s)', replace(rec.child, '_', ' '), v_label)
          else format('A sample record (%s) points at a real storm report (%s)', replace(rec.child, '_', ' '), v_label)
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
