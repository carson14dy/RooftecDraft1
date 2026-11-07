-- 010: runtime logins (T12 review F12). Request transactions and sign-in each get their own login that owns nothing,
-- so a role reset inside a request lands on a role no stronger than rooftec_app. Roles are cluster-wide: the first
-- database to run this creates them, later databases restate them. No password here: the server sets LOGIN and a SCRAM
-- verifier at start, derived from ROOFTEC_DB_LOGIN_SECRET (server/db-logins.ts). rooftec_web only ever gets
-- membership, so dumps never name it; the server's start-up check refuses either login if it holds more than this.
do $$
begin
  begin
    create role rooftec_web nologin;
  exception when duplicate_object or unique_violation then null;  -- made by another database (unique_violation: concurrently)
  end;
  begin
    create role rooftec_auth nologin;
  exception when duplicate_object or unique_violation then null;
  end;
end
$$;

-- Restated on every run. LOGIN is left alone, so a new database's migration never switches off a running server's login.
alter role rooftec_web  nosuperuser nocreatedb nocreaterole noreplication nobypassrls noinherit;
alter role rooftec_auth nosuperuser nocreatedb nocreaterole noreplication nobypassrls noinherit;

-- PostgreSQL 16 or newer: rooftec_web may only switch to rooftec_app (SET LOCAL ROLE in withTenant), never inherit it.
grant rooftec_app to rooftec_web with inherit false, set true;

-- Better Auth's four tables, and nothing else (server/auth.ts).
grant select, insert, update, delete on auth_user, auth_session, auth_account, auth_verification to rooftec_auth;

-- The company a new session acts for: the user's oldest active membership (server/auth.ts). membership has forced
-- row-level security and rooftec_auth has no rights on it; this reads it as the function's owner, for sign-in only.
create or replace function auth_first_company_id(p_user_id text) returns uuid
  language sql stable security definer set search_path = public, pg_temp
  as $$ select company_id from membership where user_id = p_user_id and revoked_at is null order by created_at limit 1 $$;
revoke all on function auth_first_company_id(text) from public;
grant execute on function auth_first_company_id(text) to rooftec_auth;

-- The one older SECURITY DEFINER function: search pg_temp last, so a session's temporary tables never stand in.
alter function company_member_names() set search_path = public, pg_temp;
