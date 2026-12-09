-- 071: the Tools page's own Notes and Tasks, and the saved lists a task sits in (A21 engine; plan A21).
--   * Every row belongs to one member (membership_id) and only that member reads or writes it: the routes filter on the member, and the
--     composite keys below keep a task in its own author's list. Carson, 2026-12-09: single-user for now; no sharing or assigning.
--   * tool_list: a saved list of tasks. The member's default list "Tasks" (is_default) is made on the member's first task or first
--     list, never by a read. It is never renamed or deleted; deleting another list moves its tasks to the default list.
--   * tool_task: a title, an optional due `date` (null when none, never 0: the groups overdue, today and later are worked out in
--     packages/domain from today's date in the company's time zone), done_at when done, and an optional job (project) link.
--   * tool_note: plain text only (no HTML is stored). A job is written as a #P-1039 token that the page resolves when it draws the note.
--   * A create carries its idempotency key; a repeat with the same key and the same content answers the same row.
--   * No dollar amount belongs in any of these rows.
create table tool_list (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  membership_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 60),
  is_default boolean not null default false,
  idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 200),
  request_sha256 text check (request_sha256 is null or request_sha256 ~ '^[0-9a-f]{64}$'),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, membership_id, id),
  unique (company_id, membership_id, idempotency_key),
  foreign key (company_id, membership_id) references membership (company_id, id),
  check ((idempotency_key is null) = (request_sha256 is null))
);
create unique index tool_list_name on tool_list (company_id, membership_id, lower(name));
create unique index tool_list_one_default on tool_list (company_id, membership_id) where is_default;

create table tool_task (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  membership_id uuid not null,
  list_id uuid not null,
  project_id uuid,
  title text not null check (length(trim(title)) between 1 and 300),
  due date,
  done_at timestamptz,
  idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 200),
  request_sha256 text check (request_sha256 is null or request_sha256 ~ '^[0-9a-f]{64}$'),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, membership_id, idempotency_key),
  foreign key (company_id, membership_id) references membership (company_id, id),
  foreign key (company_id, membership_id, list_id) references tool_list (company_id, membership_id, id),
  foreign key (company_id, project_id) references project (company_id, id),
  check ((idempotency_key is null) = (request_sha256 is null))
);
create index tool_task_by_member on tool_task (company_id, membership_id, list_id, due);

create table tool_note (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  membership_id uuid not null,
  project_id uuid,
  title text not null check (length(trim(title)) between 1 and 200),
  body text not null default '' check (length(body) <= 20000),
  pinned boolean not null default false,
  idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 200),
  request_sha256 text check (request_sha256 is null or request_sha256 ~ '^[0-9a-f]{64}$'),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, membership_id, idempotency_key),
  foreign key (company_id, membership_id) references membership (company_id, id),
  foreign key (company_id, project_id) references project (company_id, id),
  check ((idempotency_key is null) = (request_sha256 is null))
);
create index tool_note_by_member on tool_note (company_id, membership_id, updated_at desc);

do $$
declare t text;
begin
  foreach t in array array['tool_list', 'tool_task', 'tool_note'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
    execute format('create trigger %I before update on %I for each row execute function bump_revision()', t || '_revision', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function audit_row()', t || '_audit', t);
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t);
  end loop;
end
$$;
-- A request adds, edits and deletes a member's own rows; the owner, the key and the creation record never change after the insert.
grant select, insert, delete on tool_list, tool_task, tool_note to rooftec_app;
grant update (name) on tool_list to rooftec_app;
grant update (list_id, project_id, title, due, done_at) on tool_task to rooftec_app;
grant update (project_id, title, body, pinned) on tool_note to rooftec_app;
