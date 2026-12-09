-- A29 (Project: lead), engine part: the job's sales language (W40, fifteenth round), English by default, with the history of its changes.

create type sales_language as enum ('en', 'es');

alter table project add column sales_language sales_language not null default 'en';

-- ---------- the history: append-only, one row per change ----------
-- The language is set at create. Every change after that is a row here with its note, who and when (the first save is the create).
create table project_sales_language_change (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  company_id uuid not null references company (id),
  project_id uuid not null,
  previous_language sales_language not null,
  new_language sales_language not null,
  note text not null check (length(trim(note)) between 1 and 300),
  changed_by text references auth_user ("id"),
  changed_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, project_id) references project (company_id, id),
  check (previous_language <> new_language)
);
create index project_sales_language_change_job on project_sales_language_change (company_id, project_id, seq desc);

-- A change names the language it replaces (the job's current one) and is stamped here with the person and the time.
create function project_sales_language_change_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  cur sales_language;
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  -- Same right as the route's project.manage: the Owner, an Admin or the Project manager (Sales, Crew and a General contractor are refused).
  if not is_active_member(new.company_id, array['owner_admin', 'project_manager']::member_role[]) then
    raise exception 'only an active Owner, Admin or Project manager changes a job''s sales language' using errcode = 'insufficient_privilege';
  end if;
  select p.sales_language into cur from project p where p.company_id = new.company_id and p.id = new.project_id;
  if new.previous_language is distinct from cur then
    raise exception 'a sales-language change names the language it replaces' using errcode = 'check_violation';
  end if;
  new.changed_by := app_user_id();
  new.changed_at := now();
  return new;
end
$$;
create trigger project_sales_language_change_guard before insert on project_sales_language_change for each row execute function project_sales_language_change_guard();
create trigger project_sales_language_change_append_only before update or delete on project_sales_language_change for each row execute function append_only();
create trigger project_sales_language_change_no_truncate before truncate on project_sales_language_change for each statement execute function append_only();
create trigger project_sales_language_change_audit after insert on project_sales_language_change for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on project_sales_language_change for each statement execute function refuse_link_writes();
revoke all on function project_sales_language_change_guard() from public;

-- The project's language moves only with its history row, written first in the same transaction (both carry the transaction's now()).
create function project_sales_language_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if new.sales_language is distinct from old.sales_language
     and not exists (select 1 from project_sales_language_change h
                      where h.company_id = old.company_id and h.project_id = old.id
                        and h.previous_language = old.sales_language and h.new_language = new.sales_language and h.changed_at = now()) then
    raise exception 'a change of the sales language needs its note in the history' using errcode = 'check_violation';
  end if;
  return new;
end
$$;
create trigger project_sales_language_guard before update on project for each row execute function project_sales_language_guard();
revoke all on function project_sales_language_guard() from public;

-- At commit the job's language must be the one its newest history row names, so a history row cannot be written for a change that did
-- not happen (no fake history), and the language cannot move without one (project_sales_language_guard above).
create function project_sales_language_change_settled() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  cur sales_language;
begin
  select p.sales_language into cur from project p where p.company_id = new.company_id and p.id = new.project_id;
  if cur is distinct from new.new_language then
    raise exception 'a sales-language history row must match the job''s language at commit' using errcode = 'check_violation';
  end if;
  return null;
end
$$;
create constraint trigger project_sales_language_change_settled after insert on project_sales_language_change
  deferrable initially deferred for each row execute function project_sales_language_change_settled();
revoke all on function project_sales_language_change_settled() from public;

-- ---------- one contact's opt-out, wherever it was recorded ----------
-- An opt-out recorded on any job of the company wins for the same person and the same number or address on every job (the point's own
-- contact, or any contact with the same kind and normalized value). Used by the project read, the delivery recheck and the send form.
create function contact_point_opted_out(p_point uuid) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$
    select exists (
      select 1
        from contact_point me
        join contact_point cp on cp.company_id = me.company_id
         and (cp.contact_id = me.contact_id or (cp.kind = me.kind and cp.normalized = me.normalized))
        join project_contact pc on pc.company_id = cp.company_id and pc.contact_id = cp.contact_id
        join encounter_outcome e on e.company_id = pc.company_id and e.project_id = pc.project_id and e.kind = 'opt_out'
       where me.id = p_point and me.company_id = app_company_id())
  $$;

-- ---------- row-level security and grants (the house shape) ----------
alter table project_sales_language_change enable row level security;
alter table project_sales_language_change force row level security;
create policy tenant on project_sales_language_change using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on project_sales_language_change to rooftec_app;
