-- 105: the General contractor's work-day proposal (A36a engine E3; the plan's "ask to move", dated reading 2026-12-12).
--   * The General contractor proposes one work day (and a note) on a job he may write (the count rule, 042). It is a request, not a record: it
--     counts for nothing until the Owner or an Admin accepts it, and accepting it writes a work_day row through the work-day route's own code.
--   * One open proposal per job. It ends once: accepted (work_day_id names the work day it wrote), returned (with the reason) or withdrawn
--     (by the person who proposed it). Each end carries the key of the request that made it (decision_key), so a replay is told from another request.
--     A decided or withdrawn row never changes again; a row is never deleted. No amount is stored.
--   * It references only company, auth_user and project (migrations before 105). work_day_id names a work day of the same company, checked by the guard:
--     a foreign key onto work_day would change that table's own truncate refusal (t14-backstops).
create table work_day_proposal (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  proposed_day date not null,
  note text check (note is null or length(trim(note)) between 1 and 500),
  status text not null default 'open' check (status in ('open', 'accepted', 'returned', 'withdrawn')),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  proposed_by text not null references auth_user ("id"),
  decided_by text references auth_user ("id"),
  decided_at timestamptz,
  decision_reason text check (decision_reason is null or length(trim(decision_reason)) between 1 and 500),
  decision_key text check (decision_key is null or length(decision_key) between 8 and 200),
  work_day_id uuid,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id),
  check ((status = 'open') = (decided_by is null and decided_at is null)),
  check ((status = 'accepted') = (work_day_id is not null)),
  check ((status = 'returned') = (decision_reason is not null)),
  check ((status <> 'open') = (decision_key is not null))
);
create unique index work_day_proposal_one_open on work_day_proposal (company_id, project_id) where status = 'open';
-- One work day is written by one accepted proposal at most.
create unique index work_day_proposal_one_work_day on work_day_proposal (company_id, work_day_id) where work_day_id is not null;
-- A decision key (the key of an answer or of a withdrawal) ends one proposal of the company, like a propose key.
create unique index work_day_proposal_decision_key on work_day_proposal (company_id, decision_key) where decision_key is not null;
create index work_day_proposal_project_idx on work_day_proposal (company_id, project_id, created_at);

create function work_day_proposal_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'open' or not is_active_member(new.company_id, array['general_contractor']::member_role[]) then
      raise exception 'only an active General contractor proposes a work day' using errcode = 'insufficient_privilege';
    end if;
    new.proposed_by := app_user_id();
    new.created_at := now();
    return new;
  end if;
  if old.status <> 'open' then
    raise exception 'work_day_proposal_decided: a decided or withdrawn proposal does not change' using errcode = 'RT409';
  end if;
  if new.status = 'open'
     or (new.id, new.company_id, new.project_id, new.proposed_day, new.note, new.idempotency_key, new.request_sha256, new.proposed_by, new.created_at)
        is distinct from (old.id, old.company_id, old.project_id, old.proposed_day, old.note, old.idempotency_key, old.request_sha256, old.proposed_by, old.created_at) then
    raise exception 'work_day_proposal_immutable: a proposal keeps what was proposed; only its end is added' using errcode = 'check_violation';
  end if;
  if new.status = 'withdrawn' then
    if app_user_id() is distinct from old.proposed_by then
      raise exception 'only the person who proposed a work day withdraws it' using errcode = 'insufficient_privilege';
    end if;
  elsif not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin accepts or returns a proposed work day' using errcode = 'insufficient_privilege';
  elsif new.status = 'accepted' and not exists (select 1 from work_day d join agreement a on a.company_id = d.company_id and a.id = d.agreement_id
                                                where d.company_id = new.company_id and d.id = new.work_day_id and a.project_id = new.project_id
                                                  and d.work_day = new.proposed_day and d.kind = 'work') then
    raise exception 'an accepted proposal names a work day of its own job, its proposed day and the work kind' using errcode = 'foreign_key_violation';
  end if;
  new.decided_by := app_user_id();
  new.decided_at := now();
  return new;
end
$$;
revoke all on function work_day_proposal_guard() from public;

alter table work_day_proposal enable row level security;
alter table work_day_proposal force row level security;
create policy tenant on work_day_proposal using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
-- "a15_" sorts before the table's own guard, so the one plain reason (not assigned) answers first.
create trigger a15_gc_job_scope before insert or update on work_day_proposal for each row execute function gc_job_scope_guard();
create trigger work_day_proposal_guard before insert or update on work_day_proposal for each row execute function work_day_proposal_guard();
create trigger work_day_proposal_revision before update on work_day_proposal for each row execute function bump_revision();
create trigger work_day_proposal_no_delete before delete on work_day_proposal for each row execute function append_only();
create trigger work_day_proposal_no_truncate before truncate on work_day_proposal for each statement execute function append_only();
create trigger work_day_proposal_audit after insert or update or delete on work_day_proposal for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on work_day_proposal for each statement execute function refuse_link_writes();
grant select, insert on work_day_proposal to rooftec_app;
grant update (status, decided_by, decided_at, decision_reason, decision_key, work_day_id) on work_day_proposal to rooftec_app;
