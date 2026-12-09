-- 045: Show revenue totals (A16a; plan 1.4 and 1.4a). "Show revenue totals is stored per role on the server, off for every role, and checked
-- on every route that returns a company total." One append-only table with its history; a change is a new row, never an edit. The current
-- value for a role is its newest row (seq); a role with no row is off, so a new company starts with every switch off, the Owner's
-- included. The Owner and an Admin share the one Owner row; Crew have no row, and no company total ever reaches them.
-- Only an active Owner/Admin writes it ("Change a setting or the revenue-totals switch: the Owner or an Admin"). The server reads it with
-- the membership on every request, so a change applies at the next action (server/visibility.ts).

create table revenue_visibility (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  role member_role not null check (role in ('owner_admin', 'project_manager', 'estimator', 'general_contractor')),
  shown boolean not null,
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id)
);
create index revenue_visibility_head on revenue_visibility (company_id, role, seq desc);

create function revenue_visibility_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin turns revenue totals on or off for a role' using errcode = 'insufficient_privilege';
    end if;
  end if;
  new.created_by := coalesce(app_user_id(), new.created_by);
  new.created_at := now();
  return new;
end
$$;
revoke all on function revenue_visibility_guard() from public;

alter table revenue_visibility enable row level security;
alter table revenue_visibility force row level security;
create policy tenant on revenue_visibility using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on revenue_visibility to rooftec_app;
create trigger revenue_visibility_guard before insert on revenue_visibility for each row execute function revenue_visibility_guard();
create trigger revenue_visibility_append_only before update or delete on revenue_visibility for each row execute function append_only();
create trigger revenue_visibility_no_truncate before truncate on revenue_visibility for each statement execute function append_only();
create trigger revenue_visibility_audit after insert on revenue_visibility for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on revenue_visibility for each statement execute function refuse_link_writes();
