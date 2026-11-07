-- 011: the tenant context is signed (F12 review, escape-1).
--
-- withTenant (server/db.ts) sets three transaction-local settings: app.company_id, app.user_id and app.tenant_tag. Any SQL
-- on the connection can overwrite a setting, and company_member_names() lists every member's user id, so before this a
-- Crew member's request SQL could name the Owner/Admin as app.user_id (and pass is_active_member(), stamp approved_by
-- and closed_by, and write the audit actor), or name another company it knew as app.company_id.
--
-- Now app.tenant_tag is HMAC-SHA-256, under a key only the owner can read, over the company, the backend's pid, the
-- transaction's start time and the user. app_company_id() and app_user_id() return the settings only when the tag
-- matches, and refuse (42501) otherwise. A tag is good for one transaction on one connection: request SQL can read its
-- own tag but cannot make another, and a tag from another transaction never matches. The owner's own sessions
-- (migrations, the CLI, tests at the database layer) are trusted without a tag, as before.
--
-- Two writes that database-layer role checks rest on are also checked here: a membership (the role is_active_member()
-- reads) is added or changed only by an active Owner/Admin, and an audit row always names app_user_id() as its actor.

-- ---------- the key: 32 random bytes, and the HMAC pads derived from it ----------
-- No grants: only the owner, and the owner's SECURITY DEFINER functions below, read it. The server reads it as the
-- owner at start (server/db-logins.ts) and signs with it in withTenant.
create table tenant_key (
  singleton boolean primary key default true check (singleton),
  key bytea not null check (length(key) = 32),
  inner_pad bytea not null check (length(inner_pad) = 64),   -- key, zero-padded to 64 bytes, XOR 0x36 (RFC 2104)
  outer_pad bytea not null check (length(outer_pad) = 64)    -- the same, XOR 0x5c
);

do $$
declare
  -- Two version-4 UUIDs: 244 bits from the server's strong random source (gen_random_uuid).
  k bytea := decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex');
  ipad bytea := decode(repeat('36', 64), 'hex');
  opad bytea := decode(repeat('5c', 64), 'hex');
begin
  for i in 0 .. length(k) - 1 loop
    ipad := set_byte(ipad, i, get_byte(k, i) # 54);
    opad := set_byte(opad, i, get_byte(k, i) # 92);
  end loop;
  insert into tenant_key (key, inner_pad, outer_pad) values (k, ipad, opad);
end
$$;
revoke all on tenant_key from public;

-- ---------- the checked context ----------
-- The company and user of this transaction, when app.tenant_tag matches them; 42501 otherwise. Unsigned settings are
-- trusted only on the owner's own sessions (current_user here is this function's owner).
create function app_tenant_context(out company_id uuid, out user_id text)
  language plpgsql stable security definer set search_path = public, pg_temp
  as $$
declare
  v_company text := nullif(current_setting('app.company_id', true), '');
  v_user text := nullif(current_setting('app.user_id', true), '');
  v_tag text := nullif(current_setting('app.tenant_tag', true), '');
  v_expected text;
begin
  if v_tag is null then
    if pg_has_role(session_user, current_user, 'MEMBER') then
      company_id := v_company::uuid;
      user_id := v_user;
      return;
    end if;
    raise exception 'the tenant context is not signed (F12 review)' using errcode = 'insufficient_privilege';
  end if;
  if v_company is null or v_user is null then
    raise exception 'the tenant context is incomplete (F12 review)' using errcode = 'insufficient_privilege';
  end if;
  select encode(sha256(k.outer_pad || sha256(k.inner_pad || convert_to(
           v_company::uuid::text || '|' || pg_backend_pid()::text || '|'
           || ((extract(epoch from transaction_timestamp()) * 1000000)::bigint)::text || '|' || v_user, 'UTF8'))), 'hex')
    into v_expected
    from tenant_key k;
  if v_expected is null or v_expected <> v_tag then
    raise exception 'the tenant context does not match its signature (F12 review)' using errcode = 'insufficient_privilege';
  end if;
  company_id := v_company::uuid;
  user_id := v_user;
end
$$;
revoke all on function app_tenant_context() from public;
grant execute on function app_tenant_context() to rooftec_app;

-- The names every policy, trigger and query already uses, now through the checked context.
create or replace function app_company_id() returns uuid
  language sql stable
  as $$ select company_id from app_tenant_context() $$;

create or replace function app_user_id() returns text
  language sql stable
  as $$ select user_id from app_tenant_context() $$;

-- ---------- policies: the company once per statement ----------
-- app_company_id() now checks a signature, so every tenant policy reads it through a scalar subquery, which PostgreSQL
-- evaluates once per statement rather than once per row. tests/integration/table-guard.test.ts holds new policies to it.
do $$
declare
  p record;
begin
  for p in
    select c.relname, pol.polname, pg_get_expr(pol.polqual, pol.polrelid) as qual, pg_get_expr(pol.polwithcheck, pol.polrelid) as chk
      from pg_policy pol join pg_class c on c.oid = pol.polrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
  loop
    if p.qual = '(company_id = app_company_id())' and p.chk = '(company_id = app_company_id())' then
      execute format('alter policy %I on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', p.polname, p.relname);
    elsif p.qual = '(id = app_company_id())' and p.chk = '(id = app_company_id())' then
      execute format('alter policy %I on %I using (id = (select app_company_id())) with check (id = (select app_company_id()))', p.polname, p.relname);
    else
      raise exception 'policy % on % has a form 011 does not know: %', p.polname, p.relname, p.qual;
    end if;
  end loop;
end
$$;

-- Same result as 005's; the company once per call, not once per auth_user row.
create or replace function company_member_names() returns table (user_id text, name text)
  language sql stable security definer set search_path = public, pg_temp
  as $$
    select u."id", u."name" from auth_user u
     where exists (select 1 from membership m where m.user_id = u."id" and m.company_id = (select app_company_id()))
  $$;

-- ---------- a membership is added or changed only by an active Owner/Admin ----------
-- is_active_member() reads the role from membership, and rooftec_app may insert and update membership (POST and PATCH
-- /api/members, Owner/Admin only in authorize()). Without this, request SQL could make its own user an Owner/Admin.
-- The owner's own sessions (bootstrap, tests at the database layer) are not request SQL and are not checked.
create function membership_guard() returns trigger
  language plpgsql
  as $$
begin
  if pg_has_role(current_user, (select c.relowner from pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin adds or changes a membership' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger membership_guard before insert or update on membership for each row execute function membership_guard();

-- ---------- an audit row names the acting user ----------
-- rooftec_app may insert audit rows (the audit triggers run as it, and so do the export and photo audit inserts), so
-- the actor is checked here rather than trusted: always app_user_id(), which is now the signed user.
create function audit_event_actor() returns trigger
  language plpgsql
  as $$
begin
  if new.actor_user_id is distinct from app_user_id() then
    raise exception 'an audit row names the acting user (app_user_id()), not another' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger audit_event_actor before insert on audit_event for each row execute function audit_event_actor();

-- ---------- the schema version an export reports (F12 review, tests-5) ----------
-- rooftec_app has no rights on schema_migrations; the export reads the database's own version through this.
create function schema_version() returns text
  language sql stable security definer set search_path = public, pg_temp
  as $$ select max(version) from schema_migrations $$;
revoke all on function schema_version() from public;
grant execute on function schema_version() to rooftec_app;
