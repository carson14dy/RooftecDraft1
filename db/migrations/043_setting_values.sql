-- 043: values typed in Settings (A18; Carson, 2026-11-16: "The app can save values typed in settings").
--   Append-only with history: who, when, the value, where it came from. The latest row for a constant is the typed value; a row with a
--   null value clears it. docs/spec/constants.md stays the signed list: a signed line wins, and a typed value fills only a line the list
--   leaves unset (packages/domain/src/settings.ts decides; server/settings.ts reads). Only an active Owner/Admin writes.
create table setting_value (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  constant_id text not null check (constant_id ~ '^[A-Z]{3}-[0-9]+$'),
  value text check (value is null or length(value) between 1 and 500),
  source text not null default 'typed' check (source in ('typed')),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id)
);
create index setting_value_head on setting_value (company_id, constant_id, seq desc);

create function setting_value_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin types a setting' using errcode = 'insufficient_privilege';
    end if;
  end if;
  new.created_by := coalesce(app_user_id(), new.created_by);
  new.created_at := now();
  return new;
end
$$;

alter table setting_value enable row level security;
alter table setting_value force row level security;
create policy tenant on setting_value using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on setting_value to rooftec_app;
create trigger setting_value_guard before insert on setting_value for each row execute function setting_value_guard();
create trigger setting_value_append_only before update or delete on setting_value for each row execute function append_only();
create trigger setting_value_no_truncate before truncate on setting_value for each statement execute function append_only();
create trigger setting_value_audit after insert on setting_value for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on setting_value for each statement execute function refuse_link_writes();
revoke all on function setting_value_guard() from public;
