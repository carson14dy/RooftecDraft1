-- 130: owner-only mode. When ROOFTEC_OWNER_ONLY is on (the default), only a company's Owner may hold a session. The sign-in login has no
-- rights on membership (forced row-level security), so this reads it as the function's owner, as auth_first_company_id() does
-- (migration 010) and auth_has_ended_access() does (migration 070).
-- It answers one id for the one user given: the oldest company where that user holds the active Owner membership
-- (is_owner and not revoked), or null. It lists nothing and returns no other column.
create or replace function auth_owner_company_id(p_user_id text) returns uuid
  language sql stable security definer set search_path = public, pg_temp
  as $$ select company_id from membership where user_id = p_user_id and is_owner and revoked_at is null order by created_at, id limit 1 $$;
revoke all on function auth_owner_company_id(text) from public;
grant execute on function auth_owner_company_id(text) to rooftec_auth;

-- The same question for one named company, for the company switch: is this user the active Owner there? One boolean.
create or replace function auth_owns_company(p_user_id text, p_company_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp
  as $$ select exists (select 1 from membership where user_id = p_user_id and company_id = p_company_id and is_owner and revoked_at is null) $$;
revoke all on function auth_owns_company(text, uuid) from public;
grant execute on function auth_owns_company(text, uuid) to rooftec_auth;
