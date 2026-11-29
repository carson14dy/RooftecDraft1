-- T15 readiness (CG8, C.6, FX11, FX09-e2): the install readiness of a project, derived from records, and its sign-off.
-- Rules (proposed: Carson confirms):
--   * readiness_blockers(company, project) answers the eight lines of the domain (packages/domain/src/readiness.ts), in
--     its order, one row for each line that is not ready, with the domain's code. Each line reads its own source records
--     only; a stage status is never an input, and a stage move writes no evidence (invariant 10). Unknown is not ready:
--     it blocks the sign-off (status 'unknown'; payment_unknown names MNY-7). There is no measurement line (C.7).
--   * readiness_signoff is append-only and holds no money: facts_json is the domain's factsCanonical text (cents left
--     out) and facts_sha256 its SHA-256. It names the agreement, the contract version, the work order version and the
--     install entry it was checked against. A later change (a reversal, a reschedule, a change order) never touches the
--     row: the lines read the records afresh.
--   * Who signs: Owner/Admin, or an Estimator with the readiness grant (readiness_signer, 029). Crew is refused (42501).
-- A11 changes to the draft:
--   * Line 4 reads the permit record of A10 (029): the current permit is the one nothing supersedes. Drafted and Applied read
--     permit_not_pulled; Pulled, Posted, Inspection scheduled and Completed read ready; "No permit needed" (permit_required 'no',
--     whose reason the table requires) reads ready; Unknown reads permit_unknown. Plan 1.4g, Carson 2026-11-18 ("defaults on all").
--   * Line 6 compares the insurance with the install's last day (A10, "crew insurance date"), not its first.
--   * FX11-3 (signed 2026-11-16): a crew reassignment clears the crew and crew-documents lines only. The reassignment is a crew-only
--     successor of the install entry (same dates, status and confirmation note; reschedule reason crew). The schedule and site
--     review lines read the entry's schedule basis (schedule_run), the first entry of the unbroken run of identical successors,
--     so a crew-only successor neither moves the schedule line nor orphans the site review of an earlier entry in its run.
-- Locks, in this order only: lock_quote_chain(project, option), the agreement's 'pay:' lock, then 'ready:' || project.
-- Errors: RT409 "<code>: <text>" for a conflict with current state, 42501 for what is never allowed, check_violation
-- for a malformed row.

-- ---------- schedule_run: an install entry and the unbroken run of predecessors with the same schedule facts ----------
-- depth 0 is the head given; the deepest row is the schedule basis. A predecessor joins the run only while its dates, status and
-- confirmation note equal its successor's: a crew-only successor (a reassignment) stays in the run, any other change starts a new one.
create function schedule_run(p_company uuid, p_head uuid) returns table (id uuid, depth integer)
  language sql stable set search_path = public, pg_temp
  as $$
    with recursive run as (
      select e.id, e.supersedes_id, e.starts_on, e.ends_on, e.status, e.confirmation_note, 0 as depth
        from schedule_entry e where e.company_id = p_company and e.id = p_head
      union all
      select p.id, p.supersedes_id, p.starts_on, p.ends_on, p.status, p.confirmation_note, r.depth + 1
        from run r join schedule_entry p on p.company_id = p_company and p.id = r.supersedes_id
       where p.starts_on = r.starts_on and p.ends_on = r.ends_on and p.status = r.status
         and p.confirmation_note is not distinct from r.confirmation_note
    )
    select run.id, run.depth from run
  $$;
revoke all on function schedule_run(uuid, uuid) from public;
grant execute on function schedule_run(uuid, uuid) to rooftec_app;

-- ---------- readiness_blockers: the lines that are not ready ----------
create function readiness_blockers(p_company uuid, p_project uuid) returns table (line text, code text, status text)
  language plpgsql stable set search_path = public, pg_temp
  as $$
#variable_conflict use_column
declare
  ex agreement%rowtype;
  have_ex boolean;
  ag agreement%rowtype;
  have_ag boolean;
  cv uuid;
  sch uuid;
  dep bigint;
  o record;
  any_out boolean := false;
  any_pend boolean := false;
  any_null boolean := false;
  n_orders integer := 0;
  v_out bigint;
  pm permit%rowtype;
  have_pm boolean;
  en schedule_entry%rowtype;
  have_en boolean;
  m crew_member%rowtype;
  have_m boolean := false;
  wo work_order_version%rowtype;
  have_wo boolean := false;
  ac work_order_acceptance%rowtype;
  have_ac boolean;
  ins crew_document%rowtype;
  have_ins boolean;
  sr site_review%rowtype;
  have_sr boolean;
  v_code text;
begin
  -- the executed agreement, else the latest one that is not voided
  select a.* into ex from agreement a where a.company_id = p_company and a.project_id = p_project and a.state = 'executed'
   order by a.executed_at desc, a.id limit 1;
  have_ex := found;
  if have_ex then
    ag := ex;
    have_ag := true;
  else
    select a.* into ag from agreement a where a.company_id = p_company and a.project_id = p_project and a.state <> 'voided'
     order by a.approved_at desc, a.id limit 1;
    have_ag := found;
  end if;
  if have_ex then
    cv := agreement_contract_version(p_company, ex.id);
  end if;

  -- the current install entry: the install entry nothing supersedes
  select e.* into en from schedule_entry e
   where e.company_id = p_company and e.project_id = p_project and e.kind = 'install'
     and not exists (select 1 from schedule_entry n where n.company_id = e.company_id and n.supersedes_id = e.id)
   limit 1;
  have_en := found;
  if have_en and en.crew_member_id is not null then
    select c.* into m from crew_member c where c.company_id = p_company and c.id = en.crew_member_id and c.active;
    have_m := found;
  end if;

  -- 1 agreement
  v_code := null;
  if not have_ag then
    v_code := 'agreement_missing';
  elsif ag.state = 'cancelled' then
    v_code := 'agreement_cancelled';
  elsif ag.state <> 'executed' then
    v_code := 'agreement_not_executed';
  elsif not exists (select 1 from agreement_signature s where s.company_id = p_company and s.agreement_id = ag.id
                     and s.capability_mode in ('manual', 'live')) then
    v_code := 'signature_evidence_missing';
  end if;
  if v_code is not null then line := 'agreement'; code := v_code; status := 'not_ready'; return next; end if;

  -- 2 pre_start_payment: the deposit installment of the current schedule, paid plus credited
  v_code := null;
  if not have_ex then
    v_code := 'payment_unknown';
  else
    select s.id into sch from payment_schedule s where s.company_id = p_company and s.agreement_id = ex.id
     order by s.schedule_number desc limit 1;
    select i.amount_cents into dep from installment i where i.company_id = p_company and i.schedule_id = sch and i.kind = 'deposit';
    if sch is null or dep is null then
      v_code := 'payment_unknown';
    elsif installment_paid_cents(p_company, sch, 'deposit') + installment_credit_cents(p_company, sch, 'deposit') < dep then
      v_code := 'deposit_not_paid';
    end if;
  end if;
  if v_code is not null then
    line := 'pre_start_payment'; code := v_code; status := case when v_code = 'payment_unknown' then 'unknown' else 'not_ready' end; return next;
  end if;

  -- 3 materials: every order of the executed agreement, whatever its source
  v_code := null;
  if have_ex then
    for o in select x.id from material_order x where x.company_id = p_company and x.agreement_id = ex.id loop
      n_orders := n_orders + 1;
      v_out := order_outstanding_units(p_company, o.id);
      if v_out is null then any_null := true; elsif v_out > 0 then any_out := true; end if;
      if order_pending_substitution(p_company, o.id) > 0 then any_pend := true; end if;
    end loop;
  end if;
  if n_orders = 0 then
    v_code := 'material_order_missing';
  elsif any_out then
    v_code := 'materials_outstanding';
  elsif any_pend then
    v_code := 'substitution_pending';
  elsif any_null then
    v_code := 'materials_quantity_unknown';
  end if;
  if v_code is not null then
    line := 'materials'; code := v_code; status := case when v_code = 'materials_quantity_unknown' then 'unknown' else 'not_ready' end; return next;
  end if;

  -- 4 permits_holds
  v_code := null;
  if not order_hold_allows(p_company, p_project) then
    v_code := 'order_hold';
  else
    select p.* into pm from permit p where p.company_id = p_company and p.project_id = p_project
       and not exists (select 1 from permit n where n.company_id = p.company_id and n.supersedes_id = p.id)
     limit 1;
    have_pm := found;
    if not have_pm then
      v_code := 'permit_missing';
    elsif pm.permit_required = 'unknown' then
      v_code := 'permit_unknown';
    elsif pm.permit_required = 'yes' and (pm.status is null or pm.status in ('drafted', 'applied')) then
      v_code := 'permit_not_pulled';
    end if;
  end if;
  if v_code is not null then
    line := 'permits_holds'; code := v_code; status := case when v_code = 'permit_unknown' then 'unknown' else 'not_ready' end; return next;
  end if;

  -- 5 crew: the member assigned on the current install entry has decided on the latest work order of this contract version
  v_code := null;
  if not have_m then
    v_code := 'crew_not_assigned';
  else
    select w.* into wo from work_order_version w
     where w.company_id = p_company and w.project_id = p_project
       and not exists (select 1 from work_order_version n where n.company_id = w.company_id and n.supersedes_id = w.id)
     limit 1;
    have_wo := found and cv is not null and wo.contract_version_id = cv;
    if not have_wo then
      v_code := 'work_order_missing';
    else
      select a.* into ac from work_order_acceptance a
       where a.company_id = p_company and a.work_order_version_id = wo.id and a.crew_member_id = m.id;
      have_ac := found;
      if not have_ac then
        v_code := 'work_order_not_accepted';
      elsif ac.decision = 'rejected' then
        v_code := 'work_order_declined';
      end if;
    end if;
  end if;
  if v_code is not null then line := 'crew'; code := v_code; status := 'not_ready'; return next; end if;

  -- 6 crew_documents: the assigned member's current insurance certificate and W-9
  v_code := null;
  if not have_m then
    v_code := 'crew_documents_other_member';
  else
    select d.* into ins from crew_document d
     where d.company_id = p_company and d.crew_member_id = m.id and d.kind = 'insurance_certificate'
       and not exists (select 1 from crew_document n where n.company_id = d.company_id and n.supersedes_id = d.id)
     limit 1;
    have_ins := found;
    if not have_ins or ins.expires_on is null or not have_en then
      v_code := 'crew_document_unknown';
    elsif ins.expires_on < en.ends_on then
      v_code := 'crew_document_expired';
    elsif m.form_1099 is null then
      v_code := 'crew_1099_flag_unknown';
    elsif m.form_1099 and not exists (select 1 from crew_document d where d.company_id = p_company and d.crew_member_id = m.id and d.kind = 'w9') then
      v_code := 'w9_missing';
    end if;
  end if;
  if v_code is not null then
    line := 'crew_documents'; code := v_code;
    status := case when v_code in ('crew_document_unknown', 'crew_1099_flag_unknown') then 'unknown' else 'not_ready' end; return next;
  end if;

  -- 7 schedule: confirmed needs its recorded note
  v_code := null;
  if not have_en then
    v_code := 'schedule_missing';
  elsif en.status = 'cancelled' then
    v_code := 'schedule_cancelled';
  elsif en.status = 'tentative' then
    v_code := 'schedule_tentative';
  elsif en.confirmation_note is null or length(trim(en.confirmation_note)) = 0 then
    v_code := 'schedule_confirmation_missing';
  end if;
  if v_code is not null then line := 'schedule'; code := v_code; status := 'not_ready'; return next; end if;

  -- 8 site_weather_safety: the latest review of the install entry's schedule run (FX11-3)
  v_code := null;
  if have_en then
    select r.* into sr from site_review r where r.company_id = p_company
       and r.schedule_entry_id in (select x.id from schedule_run(p_company, en.id) x)
     order by r.created_at desc, r.created_xact desc, r.id desc limit 1;
    have_sr := found;
  else
    have_sr := false;
  end if;
  if not have_sr then
    v_code := 'site_review_missing';
  elsif not sr.weather_ok or not sr.site_ok then
    v_code := 'site_not_ok';
  end if;
  if v_code is not null then line := 'site_weather_safety'; code := v_code; status := 'not_ready'; return next; end if;
end
$$;
revoke all on function readiness_blockers(uuid, uuid) from public;
grant execute on function readiness_blockers(uuid, uuid) to rooftec_app;

-- ---------- readiness_signoff (append-only): the facts a signer saw and the versions they were checked against ----------
create table readiness_signoff (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  agreement_id uuid not null,
  contract_version_id uuid not null,
  work_order_version_id uuid not null,
  schedule_entry_id uuid not null,
  schema text not null check (schema = 'rooftec.readiness/1'),
  facts_json text not null,
  facts_sha256 text not null,
  signed_by text not null references auth_user ("id"),
  signed_at timestamptz not null default now(),
  signed_xact bigint not null,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  foreign key (company_id, contract_version_id) references estimate_version (company_id, id),
  foreign key (company_id, work_order_version_id) references work_order_version (company_id, id),
  foreign key (company_id, schedule_entry_id) references schedule_entry (company_id, id),
  constraint facts_hash check (facts_sha256 = encode(sha256(convert_to(facts_json, 'UTF8')), 'hex'))
);
create index readiness_signoff_project_idx on readiness_signoff (company_id, project_id, signed_at desc);

create function readiness_signoff_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  ex agreement%rowtype;
  b record;
  cv uuid;
  cur_wo uuid;
  cur_en uuid;
  doc jsonb;
  names constant text[] := array['agreement', 'pre_start_payment', 'materials', 'permits_holds', 'crew', 'crew_documents', 'schedule', 'site_weather_safety'];
begin
  if not readiness_signer(new.company_id) then
    raise exception 'only an active Owner/Admin or an Estimator with the readiness grant signs readiness' using errcode = 'insufficient_privilege';
  end if;
  select a.* into ex from agreement a where a.company_id = new.company_id and a.project_id = new.project_id and a.state = 'executed'
   order by a.executed_at desc, a.id limit 1;
  if not found then
    select r.line, r.code into b from readiness_blockers(new.company_id, new.project_id) r limit 1;
    raise exception 'not_ready: %:%', coalesce(b.line, 'agreement'), coalesce(b.code, 'agreement_missing') using errcode = 'RT409';
  end if;
  -- the locks, in this order only
  perform lock_quote_chain(ex.project_id, ex.option_id);
  perform pg_advisory_xact_lock(hashtextextended('pay:' || ex.id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('ready:' || new.project_id::text, 0));
  -- the agreement may have moved while the locks were awaited
  select a.* into ex from agreement a where a.company_id = new.company_id and a.project_id = new.project_id and a.state = 'executed'
   order by a.executed_at desc, a.id limit 1;
  if not found then
    select r.line, r.code into b from readiness_blockers(new.company_id, new.project_id) r limit 1;
    raise exception 'not_ready: %:%', coalesce(b.line, 'agreement'), coalesce(b.code, 'agreement_missing') using errcode = 'RT409';
  end if;

  cv := agreement_contract_version(new.company_id, ex.id);
  select w.id into cur_wo from work_order_version w
   where w.company_id = new.company_id and w.project_id = new.project_id
     and not exists (select 1 from work_order_version n where n.company_id = w.company_id and n.supersedes_id = w.id)
   limit 1;
  select e.id into cur_en from schedule_entry e
   where e.company_id = new.company_id and e.project_id = new.project_id and e.kind = 'install'
     and not exists (select 1 from schedule_entry n where n.company_id = e.company_id and n.supersedes_id = e.id)
   limit 1;
  -- With no work order or no install entry the crew or schedule line is a blocker, named below.
  if new.agreement_id is distinct from ex.id or new.contract_version_id is distinct from cv
     or (cur_wo is not null and new.work_order_version_id is distinct from cur_wo)
     or (cur_en is not null and new.schedule_entry_id is distinct from cur_en) then
    raise exception 'readiness_moved: the agreement, contract version, work order or install entry has changed; check readiness again' using errcode = 'RT409';
  end if;

  select r.line, r.code into b from readiness_blockers(new.company_id, new.project_id) r limit 1;
  if found then
    raise exception 'not_ready: %:%', b.line, b.code using errcode = 'RT409';
  end if;
  if cur_wo is null or cur_en is null then
    raise exception 'readiness_moved: the work order or install entry is missing' using errcode = 'RT409';
  end if;

  begin
    doc := new.facts_json::jsonb;
  exception when others then
    raise exception 'the readiness facts are a JSON document' using errcode = 'check_violation';
  end;
  if jsonb_typeof(doc) <> 'array' or jsonb_array_length(doc) <> 8
     or (select count(*) from jsonb_array_elements(doc) e where jsonb_typeof(e) = 'object' and e ->> 'line' = any (names)) <> 8
     or (select count(distinct e ->> 'line') from jsonb_array_elements(doc) e) <> 8 then
    raise exception 'the readiness facts hold the eight lines, each once' using errcode = 'check_violation';
  end if;
  if jsonb_path_exists(doc, '$.**.detail') then
    raise exception 'the readiness facts hold no money detail' using errcode = 'check_violation';
  end if;

  new.signed_by := app_user_id();
  new.signed_at := now();
  new.signed_xact := current_xact();
  return new;
end
$$;
revoke all on function readiness_signoff_guard() from public;

alter table readiness_signoff enable row level security;
alter table readiness_signoff force row level security;
create policy tenant on readiness_signoff using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on readiness_signoff to rooftec_app;

create trigger readiness_signoff_guard before insert on readiness_signoff for each row execute function readiness_signoff_guard();
create trigger readiness_signoff_append_only before update or delete on readiness_signoff for each row execute function append_only();
create trigger readiness_signoff_no_truncate before truncate on readiness_signoff for each statement execute function append_only();
create trigger readiness_signoff_audit after insert on readiness_signoff for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on readiness_signoff for each statement execute function refuse_link_writes();
