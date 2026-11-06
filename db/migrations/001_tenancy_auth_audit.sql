-- 001: tenancy, authentication and audit (T4).
--
-- Rules this file sets up (docs/spec/data-model.md, invariants.md):
--   * every company-owned table has company_id, row-level security (enabled and forced) and a tenant policy;
--     tests/integration/table-guard.test.ts fails any table that does not (invariant 1);
--   * the tenant comes from a transaction-local setting, app.company_id, set by server/db.ts from the
--     session's membership, never from a request (invariant 8);
--   * requests run as rooftec_app (SET LOCAL ROLE), so row-level security is a second layer behind authorize();
--   * foreign keys between company tables include company_id (invariant 8);
--   * editable records carry a revision that every update must quote (invariant 7);
--   * audit_event and evidence are append-only (invariant 5), and every change to a company table writes an
--     audit row;
--   * source and evidence rows carry a capability mode: simulated, manual or live (invariant 10, CG18).

create extension if not exists postgis;

-- The runtime role for request transactions. It cannot log in; the app's connection switches to it with
-- SET LOCAL ROLE inside each tenant transaction.
do $$
begin
  if not exists (select from pg_roles where rolname = 'rooftec_app') then
    create role rooftec_app nologin;
  end if;
  -- The connecting (owner) role switches to rooftec_app in each request transaction.
  execute format('grant rooftec_app to %I', current_user);
end
$$;

-- ---------- tenant context ----------
-- nullif: after a transaction-local setting ends, the setting reads as '' rather than null.
create function app_company_id() returns uuid
  language sql stable
  as $$ select nullif(current_setting('app.company_id', true), '')::uuid $$;

create function app_user_id() returns text
  language sql stable
  as $$ select nullif(current_setting('app.user_id', true), '') $$;

create type capability_mode as enum ('simulated', 'manual', 'live');
create type member_role as enum ('owner_admin', 'estimator', 'crew');

-- ---------- authentication: Better Auth 1.7 tables (global identity, not company-owned) ----------
-- Column names follow Better Auth's schema for these model names. rooftec_app has no rights on them.
create table auth_user (
  "id" text not null primary key,
  "name" text not null,
  "email" text not null unique,
  "emailVerified" boolean not null,
  "image" text,
  "createdAt" timestamptz not null default current_timestamp,
  "updatedAt" timestamptz not null default current_timestamp
);

create table auth_session (
  "id" text not null primary key,
  "expiresAt" timestamptz not null,
  "token" text not null unique,
  "createdAt" timestamptz not null default current_timestamp,
  "updatedAt" timestamptz not null,
  "ipAddress" text,
  "userAgent" text,
  "userId" text not null references auth_user ("id") on delete cascade,
  "activeCompanyId" text
);
create index auth_session_user_id_idx on auth_session ("userId");

create table auth_account (
  "id" text not null primary key,
  "accountId" text not null,
  "providerId" text not null,
  "userId" text not null references auth_user ("id") on delete cascade,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  "scope" text,
  "password" text,
  "createdAt" timestamptz not null default current_timestamp,
  "updatedAt" timestamptz not null
);
create index auth_account_user_id_idx on auth_account ("userId");

create table auth_verification (
  "id" text not null primary key,
  "identifier" text not null,
  "value" text not null,
  "expiresAt" timestamptz not null,
  "createdAt" timestamptz not null default current_timestamp,
  "updatedAt" timestamptz not null default current_timestamp
);
create index auth_verification_identifier_idx on auth_verification ("identifier");

-- ---------- shared trigger functions ----------
-- Every update bumps the revision; callers quote the revision they read (invariant 7).
create function bump_revision() returns trigger
  language plpgsql
  as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end
$$;

create function append_only() returns trigger
  language plpgsql
  as $$
begin
  raise exception '% is append-only: corrections arrive as new rows (invariant 5)', tg_table_name
    using errcode = 'insufficient_privilege';
end
$$;

-- ---------- company: the tenant root ----------
create table company (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  time_zone text not null default 'America/Chicago',          -- CLK-1
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  retain_until date                                          -- S48
);

-- ---------- audit: append-only, one row per change ----------
create table audit_event (
  id bigint generated always as identity primary key,
  company_id uuid not null references company (id),
  at timestamptz not null default now(),
  actor_user_id text,                                        -- app.user_id; null for system actions
  action text not null check (action in ('insert', 'update', 'delete', 'role_change')),
  table_name text not null,
  record_id text not null,
  before jsonb,
  after jsonb
);
create index audit_event_company_at_idx on audit_event (company_id, at desc);

create trigger audit_event_append_only before update or delete on audit_event
  for each row execute function append_only();
create trigger audit_event_no_truncate before truncate on audit_event
  for each statement execute function append_only();

-- Writes the audit row for any change to a company table. The company is the row's company_id
-- (or its id, for the company table itself).
create function audit_row() returns trigger
  language plpgsql
  as $$
declare
  row_json jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  verb text := lower(tg_op);
begin
  if tg_op = 'UPDATE' and tg_table_name = 'membership'
     and (to_jsonb(old) ->> 'role') is distinct from (to_jsonb(new) ->> 'role') then
    verb := 'role_change';
  end if;
  insert into audit_event (company_id, actor_user_id, action, table_name, record_id, before, after)
  values (
    coalesce((row_json ->> 'company_id')::uuid, (row_json ->> 'id')::uuid),
    app_user_id(),
    verb,
    tg_table_name,
    row_json ->> 'id',
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return null;
end
$$;

-- ---------- membership: who belongs to which company, with which role ----------
create table membership (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  user_id text not null references auth_user ("id"),
  role member_role not null,
  readiness_grant boolean not null default false,            -- the authorized-PM grant (Stage C)
  revoked_at timestamptz,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, user_id),
  unique (company_id, id),
  -- The grant goes only to a named Estimator, never to Crew (permissions.md).
  constraint readiness_grant_estimator_only check (not readiness_grant or role = 'estimator')
);

-- ---------- sources (CG18): definitions and the raw records taken from them ----------
create table source_definition (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  namespace text not null,                                   -- for example 'sf-building-permits'
  name text not null,
  publisher text,
  product_version text,
  urls text[] not null default '{}',
  reviewed_on date,
  rights jsonb not null default '{}',                        -- per use; an unknown right disables only that use
  attribution text,
  capability_mode capability_mode not null default 'simulated',
  enabled boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, namespace)
);

create table source_record (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  source_definition_id uuid not null,
  raw_key text not null,                                     -- G13: a string, so leading zeros survive
  payload_hash text,
  retrieved_at timestamptz not null default now(),
  capability_mode capability_mode not null,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, source_definition_id, raw_key),
  foreign key (company_id, source_definition_id) references source_definition (company_id, id)
);

-- ---------- evidence: append-only; only manual or live evidence satisfies a gate (invariant 10) ----------
create table evidence (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  kind text not null check (length(trim(kind)) > 0),        -- photo, signature, delivery, checklist line
  capability_mode capability_mode not null,
  captured_at timestamptz not null default now(),
  captured_by text references auth_user ("id"),
  subject_table text,
  subject_id text,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (company_id, id)
);

create trigger evidence_append_only before update or delete on evidence
  for each row execute function append_only();

-- ---------- triggers on every company table ----------
create trigger company_revision before update on company for each row execute function bump_revision();
create trigger membership_revision before update on membership for each row execute function bump_revision();
create trigger source_definition_revision before update on source_definition for each row execute function bump_revision();
create trigger source_record_revision before update on source_record for each row execute function bump_revision();

create trigger company_audit after insert or update or delete on company for each row execute function audit_row();
create trigger membership_audit after insert or update or delete on membership for each row execute function audit_row();
create trigger source_definition_audit after insert or update or delete on source_definition for each row execute function audit_row();
create trigger source_record_audit after insert or update or delete on source_record for each row execute function audit_row();
create trigger evidence_audit after insert on evidence for each row execute function audit_row();

-- ---------- row-level security: the second layer behind authorize() ----------
alter table company enable row level security;
alter table company force row level security;
create policy tenant on company using (id = app_company_id()) with check (id = app_company_id());

alter table membership enable row level security;
alter table membership force row level security;
create policy tenant on membership using (company_id = app_company_id()) with check (company_id = app_company_id());

alter table audit_event enable row level security;
alter table audit_event force row level security;
create policy tenant on audit_event using (company_id = app_company_id()) with check (company_id = app_company_id());

alter table source_definition enable row level security;
alter table source_definition force row level security;
create policy tenant on source_definition using (company_id = app_company_id()) with check (company_id = app_company_id());

alter table source_record enable row level security;
alter table source_record force row level security;
create policy tenant on source_record using (company_id = app_company_id()) with check (company_id = app_company_id());

alter table evidence enable row level security;
alter table evidence force row level security;
create policy tenant on evidence using (company_id = app_company_id()) with check (company_id = app_company_id());

-- ---------- what the runtime role may do ----------
grant usage on schema public to rooftec_app;
grant execute on function app_company_id(), app_user_id() to rooftec_app;
grant select, update on company to rooftec_app;
grant select, insert, update on membership to rooftec_app;
grant select, insert on audit_event to rooftec_app;
grant select, insert, update, delete on source_definition, source_record to rooftec_app;
grant select, insert on evidence to rooftec_app;
