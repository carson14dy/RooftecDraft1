-- 070: access ended (A24). A member whose every membership is revoked and who signs in with the right password is told so
-- (GET /api/me answers 401 with reason "access_ended"). The sign-in login has no rights on membership (forced row-level
-- security), so this reads it as the function's owner, as auth_first_company_id() does (migration 010).
-- It answers one boolean for the one id given: true when the user has a revoked membership and no active one. It lists
-- nothing and returns no other column. The server calls it only after Better Auth accepted the password (a live session).
create or replace function auth_has_ended_access(p_user_id text) returns boolean
  language sql stable security definer set search_path = public, pg_temp
  as $$ select exists (select 1 from membership where user_id = p_user_id and revoked_at is not null)
           and not exists (select 1 from membership where user_id = p_user_id and revoked_at is null) $$;
revoke all on function auth_has_ended_access(text) from public;
grant execute on function auth_has_ended_access(text) to rooftec_auth;
