-- 091: the Website tab's daily visit figures (A23 engine; plan A23).
--   * website_visit_day: one row per company and local day, with visitors, visits, views, bounce rate (a percent), average visit length in
--     seconds and a source note. Every figure is nullable: a missing one is unknown, never zero (invariant 6).
--   * Nothing writes it on the live app and no route writes it: there is no website behind the app (question 17). A later intake or import
--     is the writer. The app role only selects; rows come from a migration, a restore or a test (the table's owner).
--   * No dollar amount and no person belongs in a row.
create table website_visit_day (
  id uuid not null default gen_random_uuid() unique,  -- audit_row names the record by id
  company_id uuid not null references company (id),
  day date not null,
  visitors integer check (visitors is null or visitors >= 0),
  visits integer check (visits is null or visits >= 0),
  views integer check (views is null or views >= 0),
  bounce_rate numeric(5, 2) check (bounce_rate is null or bounce_rate between 0 and 100),
  avg_duration_seconds integer check (avg_duration_seconds is null or avg_duration_seconds >= 0),
  source_note text check (source_note is null or length(source_note) between 1 and 200),
  created_at timestamptz not null default now(),
  primary key (company_id, day)
);

alter table website_visit_day enable row level security;
alter table website_visit_day force row level security;
create policy tenant on website_visit_day using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
create trigger refuse_link_writes before insert or update or delete on website_visit_day for each statement execute function refuse_link_writes();
create trigger website_visit_day_audit after insert or update or delete on website_visit_day for each row execute function audit_row();

grant select on website_visit_day to rooftec_app;

-- The Activity needs-attention queue reads the newest backup run's second_copy result (034); 006 granted the app role only its other columns.
-- backup_run is an installation-wide system table: the app still never writes it.
grant select (second_copy) on backup_run to rooftec_app;
