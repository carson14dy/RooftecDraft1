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

-- ---------- one contact's opt-out and stop, wherever it was recorded ----------
-- An opt-out recorded on any job of the company wins for the same person and the same number or address on every job: the point's own
-- contact, any contact merged with it (A45, 072: coalesce(merged_into, id) is the customer, seen from the survivor or from a member), or
-- any contact with the same kind and normalized value. Two separate EXISTS clauses, so each reads an index (project_contact_contact_idx by
-- contact, encounter_outcome_opt_out_idx by job, both made below; contact_point_match_idx by company, kind, normalized) instead of scanning the company. Not security definer: row-level security
-- and the company filter apply as the caller. plpgsql, so that the merge and stop columns (added by 072, after this file) are read late.
create index project_contact_contact_idx on project_contact (company_id, contact_id);
create index encounter_outcome_opt_out_idx on encounter_outcome (company_id, project_id) where kind = 'opt_out';
create function contact_point_opted_out(p_point uuid) returns boolean
  language plpgsql stable set search_path = public, pg_temp
  as $$
declare
  me record;
begin
  select cp.company_id, cp.kind, cp.normalized, coalesce(c.merged_into, c.id) as survivor into me
    from contact_point cp join contact c on c.company_id = cp.company_id and c.id = cp.contact_id
   where cp.id = p_point and cp.company_id = app_company_id();
  if not found then
    return false;
  end if;
  -- by the customer: this contact and every contact merged with it
  if exists (
       select 1
         from contact g
         join project_contact pc on pc.company_id = g.company_id and pc.contact_id = g.id
         join encounter_outcome e on e.company_id = pc.company_id and e.project_id = pc.project_id and e.kind = 'opt_out'
        where g.company_id = me.company_id and (g.id = me.survivor or g.merged_into = me.survivor)) then
    return true;
  end if;
  -- by the number or address, on any contact of the company
  return exists (
       select 1
         from contact_point cp
         join project_contact pc on pc.company_id = cp.company_id and pc.contact_id = cp.contact_id
         join encounter_outcome e on e.company_id = pc.company_id and e.project_id = pc.project_id and e.kind = 'opt_out'
        where cp.company_id = me.company_id and cp.kind = me.kind and cp.normalized = me.normalized);
end
$$;

-- ---------- may this point be offered text (or email)? one rule for the project read and the send form ----------
-- False when: the point is not the channel's kind or has no consent for it; an opt-out stands (contact_point_opted_out, or an opt-out on the
-- job p_project); a customer's stop on the channel (contact.stop_text_at / stop_email_at, 072) is set on any contact in the merge group; or,
-- for a merged customer (more than one contact in the group), a member's phone (or email) points say no with none saying yes.
-- This mirrors server/deliveries.ts mergedStops + suppressionInputs, which refuse the same cases at send time (CG5).
create function contact_point_may_contact(p_point uuid, p_channel text, p_project uuid default null) returns boolean
  language plpgsql stable set search_path = public, pg_temp
  as $$
declare
  me record;
  merged boolean;
begin
  if p_channel not in ('text', 'email') then
    return false;
  end if;
  select cp.company_id, cp.kind, cp.consent_text, cp.consent_email, coalesce(c.merged_into, c.id) as survivor into me
    from contact_point cp join contact c on c.company_id = cp.company_id and c.id = cp.contact_id
   where cp.id = p_point and cp.company_id = app_company_id();
  if not found then
    return false;
  end if;
  if p_channel = 'text' and not (me.kind = 'phone' and me.consent_text) then
    return false;
  end if;
  if p_channel = 'email' and not (me.kind = 'email' and me.consent_email) then
    return false;
  end if;
  if contact_point_opted_out(p_point) then
    return false;
  end if;
  if p_project is not null and exists (select 1 from encounter_outcome e where e.company_id = me.company_id and e.project_id = p_project and e.kind = 'opt_out') then
    return false;
  end if;
  if exists (
       select 1 from contact g
        where g.company_id = me.company_id and (g.id = me.survivor or g.merged_into = me.survivor)
          and (case p_channel when 'text' then g.stop_text_at else g.stop_email_at end) is not null) then
    return false;
  end if;
  select count(*) > 1 into merged from contact g where g.company_id = me.company_id and (g.id = me.survivor or g.merged_into = me.survivor);
  if merged and exists (
       select 1
         from contact g
         join contact_point q on q.company_id = g.company_id and q.contact_id = g.id and q.kind::text = (case p_channel when 'text' then 'phone' else 'email' end)
        where g.company_id = me.company_id and (g.id = me.survivor or g.merged_into = me.survivor)
        group by g.id
       having not bool_or(case p_channel when 'text' then q.consent_text else q.consent_email end)) then
    return false;
  end if;
  return true;
end
$$;

-- ---------- row-level security and grants (the house shape) ----------
alter table project_sales_language_change enable row level security;
alter table project_sales_language_change force row level security;
create policy tenant on project_sales_language_change using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on project_sales_language_change to rooftec_app;
