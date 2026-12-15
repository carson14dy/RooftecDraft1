-- 270: sign-in lockout (owner 9, docs/briefs/owner9-sign-in-lockout.md). Repeated wrong passwords pause sign-in for an email, or for a
-- client address, for a time that doubles with each new lock up to a cap. The schedule is packages/domain/src/sign-in-lock.ts (LCK-1 to LCK-5).
-- Like auth_two_factor this is global identity, not company-owned: rooftec_app has no rights on it, only the sign-in login. A key is a
-- SHA-256 hex of "account:<email>" or "address:<address>", so neither a raw email nor a raw address is ever stored.
create table auth_sign_in_lock (
  "key" text primary key,
  "kind" text not null check ("kind" in ('account', 'address')),
  -- Straight failures since the last lock or the last success.
  "failures" integer not null default 0,
  -- Locks since the last success; it drives the doubling.
  "locks" integer not null default 0,
  "locked_until" timestamptz,
  "last_failed_at" timestamptz not null default now()
);
-- Pruning and the Owner's count of what is locked now read these two.
create index auth_sign_in_lock_last_failed_idx on auth_sign_in_lock ("last_failed_at");
create index auth_sign_in_lock_locked_idx on auth_sign_in_lock ("locked_until") where "locked_until" is not null;

grant select, insert, update, delete on auth_sign_in_lock to rooftec_auth;

-- An audit row names the acting user or link of its context (011, 013), and the context is refused for a session that is not the owner's or
-- signed. The sign-in lock's own audit row has no acting user or link (a lock starts without anyone signed in), so a row with neither is
-- accepted for that table only, and from the table owner's own role only: the role the definer function below runs as. Request SQL runs as rooftec_app, which is not
-- a member of the table's owner. Everything else is 013's check, unchanged.
create or replace function audit_event_actor() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  ctx record;
begin
  if new.actor_user_id is null and new.actor_link_id is null and new.table_name = 'auth_sign_in_lock'
     and pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  select r.user_id, r.link_id into ctx from app_request_context() r;
  if new.actor_user_id is distinct from ctx.user_id or new.actor_link_id is distinct from ctx.link_id then
    raise exception 'an audit row names the acting user or link of this context, not another' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;

-- Writes the one audit row for a lock start (never one per failure: audit_event is append-only and a stranger controls how many failures
-- there are). The sign-in login cannot write audit_event, so this runs as the owner (a superuser, so row-level security does not apply).
-- The company is the Owner's company of the user with that email; else that user's first company; else the only company, when exactly one
-- exists (the private app); else nothing is written. It stores the kind, the end of the lock and the lock's number: no address, no password.
create function auth_sign_in_lock_audit(p_email text, p_kind text, p_until timestamptz, p_locks integer) returns void
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  v_user text;
  v_company uuid;
begin
  if p_kind not in ('account', 'address') then
    raise exception 'sign-in lock kind % is not account or address', p_kind;
  end if;
  if p_kind = 'account' and p_email is not null then
    select "id" into v_user from auth_user where lower("email") = lower(btrim(p_email)) limit 1;
  end if;
  if v_user is not null then
    v_company := auth_owner_company_id(v_user);
    if v_company is null then v_company := auth_first_company_id(v_user); end if;
  end if;
  if v_company is null and (select count(*) from company) = 1 then
    select "id" into v_company from company;
  end if;
  if v_company is null then return; end if;
  insert into audit_event (company_id, actor_user_id, action, table_name, record_id, before, after)
  values (v_company, null, 'update', 'auth_sign_in_lock',
          case when p_kind = 'address' then 'address' else coalesce(v_user, 'unknown') end,
          null,
          jsonb_build_object('kind', p_kind, 'lockedUntil', p_until, 'lockNumber', p_locks));
end
$$;
revoke all on function auth_sign_in_lock_audit(text, text, timestamptz, integer) from public;
grant execute on function auth_sign_in_lock_audit(text, text, timestamptz, integer) to rooftec_auth;
