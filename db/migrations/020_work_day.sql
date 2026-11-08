-- T14 (C11, CLK-9): the contractor's work days on an executed agreement, the input to the lien-statement deadline
-- (unknown while CLK-9 is unset). Contractor only: the Crew entity and per-party last work come with T15.
-- Append-only: a correction is a new row naming the row it replaces.

create table work_day (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  agreement_id uuid not null,
  party text not null default 'contractor' check (party = 'contractor'),
  work_day date not null,
  corrects_id uuid,
  note text check (note is null or length(trim(note)) between 1 and 500),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  entered_by text not null references auth_user ("id"),
  entered_at timestamptz not null default now(),
  entered_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, corrects_id),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  foreign key (company_id, corrects_id) references work_day (company_id, id),
  constraint not_self check (corrects_id is distinct from id)
);
create index work_day_agreement_idx on work_day (company_id, agreement_id);

create function work_day_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin logs work days' using errcode = 'insufficient_privilege';
  end if;
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a work day belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if a.state <> 'executed' then
    raise exception 'not_executed: work days are logged on an executed agreement' using errcode = 'RT409';
  end if;
  if new.work_day < (a.executed_at at time zone a.time_zone)::date or new.work_day > (now() at time zone a.time_zone)::date then
    raise exception 'a work day is between the executed day and today, in the agreement''s local time (CLK-1)' using errcode = 'check_violation';
  end if;
  if new.corrects_id is not null and not exists (select 1 from work_day w where w.company_id = new.company_id and w.id = new.corrects_id
                                                  and w.agreement_id = new.agreement_id) then
    raise exception 'a correction names a work day of the same agreement' using errcode = 'check_violation';
  end if;
  new.entered_by := app_user_id();
  new.entered_at := now();
  new.entered_xact := current_xact();
  return new;
end
$$;
revoke all on function work_day_guard() from public;

alter table work_day enable row level security;
alter table work_day force row level security;
create policy tenant on work_day using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on work_day to rooftec_app;

create trigger work_day_guard before insert on work_day for each row execute function work_day_guard();
create trigger work_day_append_only before update or delete on work_day for each row execute function append_only();
create trigger work_day_no_truncate before truncate on work_day for each statement execute function append_only();
create trigger work_day_audit after insert on work_day for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on work_day for each statement execute function refuse_link_writes();
