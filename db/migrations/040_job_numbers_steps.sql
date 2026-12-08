-- 040: job numbers and the 12-step track (A17; plan question 7, answered 2026-11-17).
--   * job_counter: one row per company, the last job number issued. A new company's first job is P-1001. A project insert takes
--     the next number in the same transaction (an upsert holds the row until commit, so concurrent creates in one company queue and
--     never share a number). A number is never reused; a create that is rolled back, or that the create-or-open action turns into an
--     existing Project (ON CONFLICT), may leave a gap, never a repeat.
--   * project.job_number: every Project has one, unique in its company; existing Projects are numbered in creation order.
--   * project_step_entered: append-only log of the step a job entered and when, so "entered this month" can be counted.
--     The step itself is worked out in packages/domain/src/steps.ts from the stored stages, quote, closeout and retirement.
--   * lead_source gains the four sources of 2026-11-29 (ad, word_of_mouth, canvass, storm_opportunity: packages/domain/src/leads.ts)
--     and "booking" (a request made through the booking link). Reading of plan A17 ("lead source, retire reason and work type lists
--     with booking and canvass"): both words are lead sources; a retirement reason or work type is never a booking or a canvass.
alter type lead_source add value if not exists 'ad';
alter type lead_source add value if not exists 'word_of_mouth';
alter type lead_source add value if not exists 'canvass';
alter type lead_source add value if not exists 'storm_opportunity';
alter type lead_source add value if not exists 'booking';

-- ---------- job_counter ----------
create table job_counter (
  id uuid not null default gen_random_uuid() unique,  -- audit_row names the record by id
  company_id uuid primary key references company (id),
  last_number integer not null check (last_number >= 1000),
  updated_at timestamptz not null default now()
);

alter table project add column job_number integer;
-- The backfill goes through the project triggers (an audit row and a revision bump per job); no trigger is disabled.
update project p set job_number = n.num
  from (select id, 1000 + row_number() over (partition by company_id order by created_at, id) as num from project) n
  where n.id = p.id;
insert into job_counter (company_id, last_number) select company_id, max(job_number) from project group by company_id;
alter table project alter column job_number set not null;
alter table project add constraint project_job_number_unique unique (company_id, job_number);

create function project_take_job_number() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
  as $$
begin
  insert into job_counter as c (company_id, last_number) values (new.company_id, 1001)
    on conflict (company_id) do update set last_number = c.last_number + 1, updated_at = now()
    returning c.last_number into new.job_number;
  return new;
end
$$;
revoke all on function project_take_job_number() from public;
create trigger project_job_number before insert on project for each row execute function project_take_job_number();

-- A number never changes.
create function project_job_number_fixed() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if new.job_number is distinct from old.job_number then
    raise exception 'a job number never changes' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger project_job_number_fixed before update on project for each row execute function project_job_number_fixed();

-- ---------- project_step_entered (append-only) ----------
create table project_step_entered (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  project_id uuid not null,
  step text not null check (step in ('opportunity-leads', 'leads', 'inspection', 'quote', 'proposal', 'agreement', 'materials', 'install',
                                     'closeout', 'paid', 'follow-up', 'lost-dead')),
  entered_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, project_id) references project (company_id, id)
);
create index project_step_entered_head on project_step_entered (company_id, project_id, seq desc);
create index project_step_entered_period on project_step_entered (company_id, step, entered_at);

-- The first entry of every existing job: the step it is in now is worked out by the server at its next write, so the log starts with "leads".
-- (Backfilled before the audit trigger exists: a backfill is not a person's change.)
insert into project_step_entered (company_id, project_id, step, entered_at)
  select company_id, id, case when status <> 'retired' then 'leads' when retirement_reason = 'completed' then 'follow-up' else 'lost-dead' end, created_at from project;

do $$
declare t text;
begin
  foreach t in array array['job_counter', 'project_step_entered'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
    execute format('create trigger %I after insert or update on %I for each row execute function audit_row()', t || '_audit', t);
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t);
  end loop;
end
$$;
-- The counter is read by requests and written only by the trigger above (as the owner); the log is appended by the server.
grant select on job_counter to rooftec_app;
grant select, insert on project_step_entered to rooftec_app;
create trigger project_step_entered_append_only before update or delete on project_step_entered for each row execute function append_only();
create trigger project_step_entered_no_truncate before truncate on project_step_entered for each statement execute function append_only();
