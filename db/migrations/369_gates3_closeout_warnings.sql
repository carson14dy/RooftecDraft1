-- 369 (Gates 3, readiness and closeout): the database half of the warn + Acknowledge block for the install sign-off and the closeout rules
-- (docs/spec/acknowledge.md "Trigger twins"). Carson, 2026-12-16: "Nothing for the owner should be blocked".
-- Each guard is rewritten in place from its LIVE definition (031/032, then 037's, 042's and 076's rewrites, which a copy of the originals would undo),
-- and ONLY the converted raises change: they pass when the route has recorded the press (warning_acknowledged(subject table, subject id, key); the
-- subject is the job, and for a callback the original job). Every other raise stays byte for byte; each edit below must match exactly once.
-- Redefined: readiness_signoff_guard, completion_record_guard, project_callback_guard.
-- Not touched: readiness_blockers (no raises; the parity test holds it to the TypeScript), closeout_document_guard (the certificate prints the
-- physical completion day and the warranty prints its facts, and the document builders cannot print an unknown; a refusal kept, reported), every other
-- lane's line (agreement, deposit, permit and holds, crew documents, unknown statuses, paid, certificate, warranty, labor years, paperwork).
-- Also: a sign-off may name no work order or no install entry (an acknowledged line), so those two columns allow null.

alter table readiness_signoff alter column work_order_version_id drop not null;
alter table readiness_signoff alter column schedule_entry_id drop not null;

create function pg_temp.patch_369(p_fn regprocedure, p_old text, p_new text) returns void
  language plpgsql
  as $$
declare
  def text := pg_get_functiondef(p_fn);
  n integer := (length(def) - length(replace(def, p_old, ''))) / length(p_old);
begin
  if n <> 1 then
    raise exception '369: % holds % place(s) matching [%], expected 1', p_fn, n, p_old;
  end if;
  execute replace(def, p_old, p_new);
end
$$;

-- ---------- readiness_signoff_guard: the not-ready lines that warn pass once acknowledged ----------
-- The blockers are read all, not the first: a refusal line (agreement, deposit, permit and holds, crew documents, an unknown) still raises as before.
select pg_temp.patch_369('readiness_signoff_guard()'::regprocedure,
$old$  select r.line, r.code into b from readiness_blockers(new.company_id, new.project_id) r limit 1;
  if found then
    raise exception 'not_ready: %:%', b.line, b.code using errcode = 'RT409';
  end if;
  if cur_wo is null or cur_en is null then
    raise exception 'readiness_moved: the work order or install entry is missing' using errcode = 'RT409';
  end if;$old$,
$new$  for b in select r.line, r.code from readiness_blockers(new.company_id, new.project_id) r loop
    if b.code = any (array['material_order_missing', 'materials_outstanding', 'substitution_pending', 'crew_not_assigned', 'work_order_missing',
                           'work_order_not_accepted', 'work_order_declined', 'schedule_missing', 'schedule_cancelled', 'schedule_tentative',
                           'schedule_confirmation_missing', 'site_review_missing', 'site_not_ok'])
       and warning_acknowledged('project', new.project_id::text, 'readiness.' || b.code) then
      continue;
    end if;
    raise exception 'not_ready: %:%', b.line, b.code using errcode = 'RT409';
  end loop;
  if (cur_wo is null or cur_en is null) and not warning_acknowledged('project', new.project_id::text, 'readiness.work_order_or_install_missing') then
    raise exception 'readiness_moved: the work order or install entry is missing' using errcode = 'RT409';
  end if;$new$);

-- ---------- completion_record_guard: the completion day, the stage photos and the open punch items warn; physical_missing warns when closing ----------
select pg_temp.patch_369('completion_record_guard()'::regprocedure,
$old$    if new.completed_on > v_today then$old$,
$new$    if new.completed_on > v_today and not warning_acknowledged('project', new.project_id::text, 'closeout.completed_on_future') then$new$);
select pg_temp.patch_369('completion_record_guard()'::regprocedure,
$old$    if v_first is not null and new.completed_on < v_first then$old$,
$new$    if v_first is not null and new.completed_on < v_first and not warning_acknowledged('project', new.project_id::text, 'closeout.completed_on_before_work') then$new$);
select pg_temp.patch_369('completion_record_guard()'::regprocedure,
$old$    if v_floor is not null and new.completed_on < v_floor then$old$,
$new$    if v_floor is not null and new.completed_on < v_floor and not warning_acknowledged('project', new.project_id::text, 'closeout.completed_on_before_start') then$new$);
select pg_temp.patch_369('completion_record_guard()'::regprocedure,
$old$p.stage = s and p.state = 'synced') then$old$,
$new$p.stage = s and p.state = 'synced')
         and not warning_acknowledged('project', new.project_id::text, 'closeout.missing_stage_photo') then$new$);
select pg_temp.patch_369('completion_record_guard()'::regprocedure,
$old$      raise exception 'punch_open: an open punch item remains' using errcode = 'RT409';$old$,
$new$      if not warning_acknowledged('project', new.project_id::text, 'closeout.punch_open') then
        raise exception 'punch_open: an open punch item remains' using errcode = 'RT409';
      end if;$new$);
select pg_temp.patch_369('completion_record_guard()'::regprocedure,
$old$      raise exception 'physical_missing: physical completion is not recorded' using errcode = 'RT409';$old$,
$new$      if not warning_acknowledged('project', new.project_id::text, 'closeout.physical_missing') then
        raise exception 'physical_missing: physical completion is not recorded' using errcode = 'RT409';
      end if;$new$);

-- ---------- project_callback_guard: a callback before the original is physically complete warns (the subject is the original job) ----------
select pg_temp.patch_369('project_callback_guard()'::regprocedure,
$old$    raise exception 'callback_needs_completion: the original job is not physically complete' using errcode = 'RT409';$old$,
$new$    if not warning_acknowledged('project', o.id::text, 'closeout.callback_before_completion') then
      raise exception 'callback_needs_completion: the original job is not physically complete' using errcode = 'RT409';
    end if;$new$);
