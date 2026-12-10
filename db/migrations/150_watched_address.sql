-- 150: watched past-customer addresses and the storm-day notice (A41 Maps; docs/briefs/a41-maps.md).
--   * watched_address: one row per company and property. A watch is on while its newest event is "started".
--   * watched_address_event: started or stopped, who, when, why. Append-only: a stop keeps the history, a restart is a new "started".
--     The person and the time come from the signed context, never from the request. A37 (closeout) starts a watch through the same
--     server function (server/map/watched.ts startWatch); until A37 the Owner or an Admin starts one by hand.
--   * storm_day_notice_sent: a company gets one storm-day notice per storm day; importing the day again sends none.
--   No dollar amount, name or contact belongs in any of these rows.
create table watched_address (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  property_id uuid not null,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, property_id),
  foreign key (company_id, property_id) references property (company_id, id)
);

create table watched_address_event (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  watched_address_id uuid not null,
  kind text not null check (kind in ('started', 'stopped')),
  by_user text references auth_user ("id"),
  at timestamptz not null default now(),
  reason text check (reason is null or length(trim(reason)) between 1 and 500),
  unique (company_id, id),
  foreign key (company_id, watched_address_id) references watched_address (company_id, id)
);
create index watched_address_event_head on watched_address_event (company_id, watched_address_id, seq desc);

create table storm_day_notice_sent (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  storm_day date not null,
  watched_count integer not null check (watched_count >= 1),
  sent_at timestamptz not null default now(),
  unique (company_id, storm_day)
);

-- The event's person and time are the signed-in member and the clock (a migration or a restore, the table's owner, keeps what it writes).
create function watched_address_event_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    new.by_user := app_user_id();
    new.at := now();
  end if;
  return new;
end
$$;
revoke all on function watched_address_event_guard() from public;
create trigger watched_address_event_guard before insert on watched_address_event for each row execute function watched_address_event_guard();
create trigger watched_address_event_append_only before update or delete on watched_address_event for each row execute function append_only();
create trigger watched_address_event_no_truncate before truncate on watched_address_event for each statement execute function append_only();

do $$
declare t text;
begin
  foreach t in array array['watched_address', 'watched_address_event', 'storm_day_notice_sent'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
    execute format('grant select, insert on %I to rooftec_app', t);
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t);
    execute format('create trigger %I after insert on %I for each row execute function audit_row()', t || '_audit', t);
  end loop;
end
$$;
