-- 073: the Index's soft delete (A47 engine, T1).
--   * project.deleted_at, deleted_by, delete_note: a retired job can be deleted and restored (S6). The note is an audit note kept with the
--     job; project_audit (002) records every change to these columns. Time and person are set together or both null, and only a retired
--     job can be deleted (checks). Restoring clears the three columns; the job stays retired, in the Archive.
--   * Nothing is deleted on a timer (Carson, 2026-11-17): the restore window is the setting IDX-1 (constants.md), read in code. It decides
--     only which tab lists a deleted job, never whether the job exists.
--   * index_action: one row per delete or restore request, keyed by the caller's idempotency key, so a repeat press replays. It holds the
--     project id as plain data with no foreign key, so a later permanent delete of the job leaves it standing.
alter table project
  add column deleted_at timestamptz,
  add column deleted_by text references auth_user ("id"),
  add column delete_note text check (delete_note is null or length(delete_note) <= 1000);
alter table project
  add constraint deleted_time_and_person check ((deleted_at is null) = (deleted_by is null)),
  add constraint deleted_note_needs_delete check (delete_note is null or deleted_at is not null),
  add constraint only_retired_deleted check (deleted_at is null or status = 'retired');
create index project_deleted_idx on project (company_id, deleted_at) where deleted_at is not null;

create table index_action (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  action text not null check (action in ('delete', 'restore')),
  project_id uuid not null,
  by_user_id text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, idempotency_key)
);
alter table index_action enable row level security;
alter table index_action force row level security;
create policy tenant on index_action using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
create trigger index_action_audit after insert or update or delete on index_action for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on index_action for each statement execute function refuse_link_writes();
grant select, insert on index_action to rooftec_app;
