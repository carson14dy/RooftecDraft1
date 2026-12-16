
-- 341 (legal1): a warning is a button, never a wall. Where a rule used to refuse an action, the screen now says what the rule is and what is
-- not met, and the person presses Acknowledge; the action then goes through. This table is the record of that press (Carson, 2026-12-16:
-- "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"; "Nothing for the owner should be
-- blocked"). docs/spec/acknowledge.md says how a route uses it.
--   warning_key      which rule (a short lowercase key, for example 'agreement.send_without_notice')
--   subject_table / subject_id   the record the warning was about
--   fingerprint      sha256 of the key, the subject and the facts at that moment (server/warnings.ts): a warning whose facts changed has a new
--                    fingerprint and asks again
--   warning_text     the sentence the person saw; warning_values the facts it was about
-- Append-only: no update, delete or truncate; row-level security by company; audit_row; the job's History shows the row by its project_id.
-- Any active member of the company may press Acknowledge for an action they may do; who and when are the guard's, never the caller's.
create table warning_ack (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  project_id uuid,
  warning_key text not null check (warning_key ~ '^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)*$' and length(warning_key) <= 80),
  subject_table text not null check (subject_table ~ '^[a-z][a-z0-9_]*$' and length(subject_table) <= 63),
  subject_id text not null check (length(subject_id) between 1 and 80),
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  warning_text text not null check (length(trim(warning_text)) between 1 and 2000),
  warning_values jsonb not null,
  acknowledged_by text not null references auth_user ("id"),
  acknowledged_at timestamptz not null default now(),
  created_xact bigint not null default current_xact(),
  unique (company_id, id),
  unique (company_id, subject_table, subject_id, warning_key, fingerprint),
  foreign key (company_id, project_id) references project (company_id, id)
);
create index warning_ack_project_idx on warning_ack (company_id, project_id, seq);

create function warning_ack_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, enum_range(null::member_role)) then
      raise exception 'only an active member of the company acknowledges a warning' using errcode = 'insufficient_privilege';
    end if;
  end if;
  new.acknowledged_by := coalesce(app_user_id(), new.acknowledged_by);
  new.acknowledged_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;

alter table warning_ack enable row level security;
alter table warning_ack force row level security;
create policy tenant on warning_ack using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on warning_ack to rooftec_app;
create trigger warning_ack_guard before insert on warning_ack for each row execute function warning_ack_guard();
create trigger warning_ack_append_only before update or delete on warning_ack for each row execute function append_only();
create trigger warning_ack_no_truncate before truncate on warning_ack for each statement execute function append_only();
create trigger warning_ack_audit after insert on warning_ack for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on warning_ack for each statement execute function refuse_link_writes();

revoke all on function warning_ack_guard() from public;
