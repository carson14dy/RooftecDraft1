-- 044: custom rates (A18; plan 1.4c, Carson 2026-11-16 and 2026-11-17).
--   A custom price sits beside its signed default: the customer base rates PRC-1 and PRC-2, the labor lines LAB-1 and LAB-3, and the pitch
--   lines LAB-2 and LAB-4. MAT-2 takes no custom value (the check below). Append-only: who, when, the value before, the value after and
--   the source. "Restore the default" is a new row whose value_after is null; the signed value is read again and every row stays.
--   The reader's order is custom, then signed, then unknown (packages/domain/src/settings.ts). A version already made keeps its own prices.
--   value_before and value_after are JSON text: a dollar string, a pitch rise string, or {"rise","inclusive"} for LAB-4.
--   Which role may write which line is checked by the route (server/settings.ts); the database holds the Owner/Admin-only lines.
create table custom_rate (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  constant_id text not null check (constant_id in ('PRC-1', 'PRC-2', 'LAB-1', 'LAB-2', 'LAB-3', 'LAB-4')),
  value_before text,
  value_after text,
  source text not null default 'typed' check (source in ('typed')),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id)
);
create index custom_rate_head on custom_rate (company_id, constant_id, seq desc);

create function custom_rate_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if new.constant_id in ('LAB-2', 'LAB-4') and not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin sets LAB-2 or LAB-4' using errcode = 'insufficient_privilege';
    end if;
  end if;
  new.created_by := coalesce(app_user_id(), new.created_by);
  new.created_at := now();
  return new;
end
$$;

alter table custom_rate enable row level security;
alter table custom_rate force row level security;
create policy tenant on custom_rate using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on custom_rate to rooftec_app;
create trigger custom_rate_guard before insert on custom_rate for each row execute function custom_rate_guard();
create trigger custom_rate_append_only before update or delete on custom_rate for each row execute function append_only();
create trigger custom_rate_no_truncate before truncate on custom_rate for each statement execute function append_only();
create trigger custom_rate_audit after insert on custom_rate for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on custom_rate for each statement execute function refuse_link_writes();
revoke all on function custom_rate_guard() from public;
