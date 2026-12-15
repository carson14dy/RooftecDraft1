-- 131: owner two-factor sign-in (G11, stronger Owner verification). Better Auth's twoFactor plugin (TOTP and one-time backup codes),
-- opt-in per account: nothing changes for an account that has not turned it on. Column names follow the plugin's schema for these
-- model names (node_modules/better-auth/dist/plugins/two-factor/schema.mjs), quoted camelCase like migration 001's auth_* tables.
-- "secret" and "backupCodes" are stored encrypted by Better Auth (symmetric, keyed from BETTER_AUTH_SECRET). Like the other auth_*
-- tables this is global identity, not company-owned; rooftec_app has no rights on it, and the nightly pg_dump covers it with the rest.
alter table auth_user add column "twoFactorEnabled" boolean not null default false;

create table auth_two_factor (
  "id" text not null primary key,
  "secret" text not null,
  "backupCodes" text not null,
  "userId" text not null references auth_user ("id") on delete cascade,
  "verified" boolean not null default true,
  "failedVerificationCount" integer not null default 0,
  "lockedUntil" timestamptz
);
create index auth_two_factor_user_id_idx on auth_two_factor ("userId");
create index auth_two_factor_secret_idx on auth_two_factor ("secret");

-- The sign-in login uses it like its other four tables (server/db-logins.ts AUTH_GRANTS).
grant select, insert, update, delete on auth_two_factor to rooftec_auth;
