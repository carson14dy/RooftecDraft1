-- 061: notices and each person's choice of kinds (A20a; plan A20a, the bell).
--   * notification: one notice for one member (membership_id), written in the same transaction as the event it tells of
--     (server/notifications.ts notify()). `payload` holds display facts only (a job number, a version number): never an amount,
--     a rate, a payment or a commission, and never an owner name or contact taken from a public source. Its text is built from
--     the payload when it is read. Only read_at changes after the insert.
--   * notification_choice: one row per member and kind once the member turns a kind off or on again; no row means on.
--   * Notices that are worked out when the bell is read (the backup notice) are never stored here: no background job.
create table notification (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  membership_id uuid not null,
  kind text not null check (length(kind) between 1 and 60),
  subject_table text check (subject_table is null or length(subject_table) between 1 and 60),
  subject_id uuid,
  event_at timestamptz not null default now(),
  read_at timestamptz,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and length(payload::text) <= 2000),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, membership_id) references membership (company_id, id),
  check ((subject_table is null) = (subject_id is null))
);
create index notification_by_member on notification (company_id, membership_id, event_at desc);

create table notification_choice (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  membership_id uuid not null,
  kind text not null check (length(kind) between 1 and 60),
  enabled boolean not null,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, membership_id, kind),
  foreign key (company_id, membership_id) references membership (company_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['notification', 'notification_choice'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
    execute format('create trigger %I before update on %I for each row execute function bump_revision()', t || '_revision', t);
    execute format('create trigger %I after insert or update on %I for each row execute function audit_row()', t || '_audit', t);
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t);
  end loop;
end
$$;
-- A request reads notices and marks them read; it never edits one. A choice changes only its on/off.
grant select, insert on notification to rooftec_app;
grant update (read_at) on notification to rooftec_app;
grant select, insert on notification_choice to rooftec_app;
grant update (enabled) on notification_choice to rooftec_app;
