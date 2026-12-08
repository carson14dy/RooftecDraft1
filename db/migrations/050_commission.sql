-- 050: Sales commission, the record and the rule (A15b; plan 1.4h, rows W35 to W54; constants COM-1 to COM-7).
-- Commission is a share of the job's profit on each cleared payment. It is paid out of profit: it is no cost line and joins no cost total.
-- The app keeps the record only: no payroll, no money sent. Three tables, each with row-level security on company_id, the audit trigger,
-- no delete and no truncate:
--   commission_rate     the two company rates (company or assigned lead, lead the rep found) with their start day. Append-only.
--   project_lead_type   a job's lead type with its change history. Append-only; the newest row is the current lead type.
--   commission_line     one line per cleared payment, per refund or return, and one closeout adjustment per job. The amounts, rates and
--                       profit used are fixed when the line is made; the one thing that moves is its state (earned, approved, paid out).

create type commission_lead_type as enum ('company', 'found');
create type commission_kind as enum ('payment', 'reversal', 'closeout_adjustment');
create type commission_state as enum ('earned', 'approved', 'paid_out');
create type commission_profit_source as enum ('estimate', 'actual_costs');

-- ---------- 1. the two company rates ----------
create table commission_rate (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  company_lead_pct bigint not null check (company_lead_pct between 0 and 1000000),   -- percent to 4 decimals: 12% is 120000
  found_by_pct bigint not null check (found_by_pct between 0 and 1000000),
  start_day date not null,
  set_by text not null references auth_user ("id"),
  set_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, start_day)
);

create function commission_rate_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v_tz text;
  v_today date;
  v_latest date;
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin sets the commission rates' using errcode = 'insufficient_privilege';
  end if;
  select c.time_zone into v_tz from company c where c.id = new.company_id;
  v_today := (now() at time zone v_tz)::date;
  select max(r.start_day) into v_latest from commission_rate r where r.company_id = new.company_id;
  -- A pair starts after today and after the one before it (the constants page's base pair, COM-3 and COM-4, is the first), so no job already executed meets it.
  if new.start_day <= v_today or (v_latest is not null and new.start_day <= v_latest) then
    raise exception 'a new pair of commission rates starts after today and after the pair before it' using errcode = 'check_violation';
  end if;
  new.set_by := app_user_id();
  new.set_at := now();
  return new;
end
$$;
create trigger commission_rate_guard before insert on commission_rate for each row execute function commission_rate_guard();
create trigger commission_rate_append_only before update or delete on commission_rate for each row execute function append_only();
create trigger commission_rate_no_truncate before truncate on commission_rate for each statement execute function append_only();
create trigger commission_rate_audit after insert on commission_rate for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on commission_rate for each statement execute function refuse_link_writes();
revoke all on function commission_rate_guard() from public;

-- ---------- 2. a job's lead type, with its history ----------
create table project_lead_type (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  company_id uuid not null references company (id),
  project_id uuid not null,
  previous_lead_type commission_lead_type,                   -- null: nothing was recorded before (a job reads as a company lead until one is)
  lead_type commission_lead_type not null,
  reason text not null check (length(trim(reason)) between 1 and 300),
  changed_by text not null references auth_user ("id"),
  changed_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, project_id) references project (company_id, id)
);
create index project_lead_type_job on project_lead_type (company_id, project_id, seq desc);

create function project_lead_type_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  cur commission_lead_type;
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  select t.lead_type into cur from project_lead_type t
   where t.company_id = new.company_id and t.project_id = new.project_id order by t.seq desc limit 1;
  if new.previous_lead_type is distinct from cur then
    raise exception 'a lead-type change names the lead type it replaces' using errcode = 'check_violation';
  end if;
  if new.lead_type = coalesce(cur, 'company') then
    raise exception 'that is already the job''s lead type' using errcode = 'check_violation';
  end if;
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    -- A lead a Sales person enters himself is found by him: the one first row he may write, for a job he sold.
    if not (cur is null and new.lead_type = 'found' and is_active_member(new.company_id, array['estimator']::member_role[])
            and exists (select 1 from project p where p.company_id = new.company_id and p.id = new.project_id and p.sold_by = app_user_id())) then
      raise exception 'only an active Owner/Admin changes a job''s lead type' using errcode = 'insufficient_privilege';
    end if;
  end if;
  new.changed_by := app_user_id();
  new.changed_at := now();
  return new;
end
$$;
create trigger project_lead_type_guard before insert on project_lead_type for each row execute function project_lead_type_guard();
create trigger project_lead_type_append_only before update or delete on project_lead_type for each row execute function append_only();
create trigger project_lead_type_no_truncate before truncate on project_lead_type for each statement execute function append_only();
create trigger project_lead_type_audit after insert on project_lead_type for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on project_lead_type for each statement execute function refuse_link_writes();
revoke all on function project_lead_type_guard() from public;

-- ---------- 3. the commission line ----------
create table commission_line (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  company_id uuid not null references company (id),
  project_id uuid not null,
  person_id text not null references auth_user ("id"),                 -- the job's seller when the line was made; an ended member keeps the line
  kind commission_kind not null,
  payment_event_id uuid,                                                -- the payment (or refund) the line follows; null for the closeout adjustment
  reverses_line_id uuid,                                                -- a reversal names the line it reverses
  lead_type commission_lead_type not null,
  rate_pct bigint check (rate_pct is null or rate_pct between 0 and 1000000),   -- the rate used; null while the rates were unset
  payment_cents bigint check (payment_cents is null or payment_cents > 0),     -- the payment (or the refunded amount) the line follows
  contract_cents bigint check (contract_cents is null or contract_cents > 0),  -- the contract price used
  profit_cents bigint,                                                  -- the profit used (may be negative); null while unknown
  profit_source commission_profit_source not null,
  amount_cents bigint,                                                  -- null: unknown, never zero
  unknown_reason text,
  cleared_on date,                                                      -- the day the payment cleared (the Owner's; Sales never see it)
  state commission_state not null default 'earned',
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  approved_by text references auth_user ("id"),
  approved_at timestamptz,
  paid_out_by text references auth_user ("id"),
  paid_out_at timestamptz,
  unique (company_id, id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, payment_event_id) references payment_event (company_id, id),
  foreign key (company_id, reverses_line_id) references commission_line (company_id, id),
  constraint amount_or_unknown check ((amount_cents is null) = (unknown_reason is not null)),
  constraint kind_shape check (
    (kind = 'payment' and payment_event_id is not null and reverses_line_id is null and payment_cents is not null and (amount_cents is null or amount_cents >= 0))
    or (kind = 'reversal' and payment_event_id is not null and reverses_line_id is not null and payment_cents is not null and (amount_cents is null or amount_cents <= 0))
    or (kind = 'closeout_adjustment' and payment_event_id is null and reverses_line_id is null and payment_cents is null)),
  constraint state_shape check (
    (state = 'earned' and approved_by is null and approved_at is null and paid_out_by is null and paid_out_at is null)
    or (state = 'approved' and amount_cents is not null and approved_by is not null and approved_at is not null and paid_out_by is null and paid_out_at is null)
    or (state = 'paid_out' and amount_cents is not null and approved_by is not null and approved_at is not null and paid_out_by is not null and paid_out_at is not null))
);
create unique index commission_line_one_per_event on commission_line (company_id, payment_event_id) where kind in ('payment', 'reversal');
create unique index commission_line_one_adjustment on commission_line (company_id, project_id) where kind = 'closeout_adjustment';
create index commission_line_person on commission_line (company_id, person_id, seq);
create index commission_line_job on commission_line (company_id, project_id, seq);

create function commission_line_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  moved text[] := array['state', 'approved_by', 'approved_at', 'paid_out_by', 'paid_out_at'];
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin makes, approves or pays out a commission line' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' then
    if new.state <> 'earned' then
      raise exception 'a commission line starts earned' using errcode = 'check_violation';
    end if;
    -- The line follows the job's seller whatever the member's role is now, or whether access has ended: a role change never blocks a payment.
    if not exists (select 1 from membership m where m.company_id = new.company_id and m.user_id = new.person_id) then
      raise exception 'a commission line is for a member of the company' using errcode = 'check_violation';
    end if;
    if new.payment_event_id is not null and not exists (select 1 from payment_event e where e.company_id = new.company_id and e.id = new.payment_event_id and e.project_id = new.project_id) then
      raise exception 'a commission line follows a payment of its own job' using errcode = 'check_violation';
    end if;
    new.created_by := app_user_id();
    new.created_at := now();
    return new;
  end if;
  -- An update only moves the state forward: earned, approved, paid out. Nothing else about a line changes, ever.
  if (to_jsonb(new) - moved) is distinct from (to_jsonb(old) - moved) then
    raise exception 'a commission line is append-only: only its state moves' using errcode = 'insufficient_privilege';
  end if;
  if old.state = 'earned' and new.state = 'approved' then
    if old.amount_cents is null then
      raise exception 'a line with an unknown amount cannot be approved' using errcode = 'check_violation';
    end if;
    new.approved_by := app_user_id();
    new.approved_at := now();
  elsif old.state = 'approved' and new.state = 'paid_out' then
    new.paid_out_by := app_user_id();
    new.paid_out_at := now();
  else
    raise exception 'a commission line moves from earned to approved to paid out, once each' using errcode = 'check_violation';
  end if;
  return new;
end
$$;
create trigger commission_line_guard before insert or update on commission_line for each row execute function commission_line_guard();
create trigger commission_line_no_delete before delete on commission_line for each row execute function append_only();
create trigger commission_line_no_truncate before truncate on commission_line for each statement execute function append_only();
create trigger commission_line_audit after insert or update on commission_line for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on commission_line for each statement execute function refuse_link_writes();
revoke all on function commission_line_guard() from public;

-- ---------- row-level security and grants ----------
-- The house pattern: one tenant policy on company_id, read through a scalar subquery (tests/integration/table-guard.test.ts holds every
-- policy to that exact shape). Who reads which line is the routes' rule (commission.read, commission.manage, Sales only their own); the
-- database's own part is who may WRITE (the guards above: an active Owner or Admin) and that nothing is deleted. Read isolation by role or
-- by a customer's signed link cannot be written as a policy under that shape; it is an open item in docs/tasks/A15b.md.
do $$
declare t text;
begin
  foreach t in array array['commission_rate', 'project_lead_type', 'commission_line'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
  end loop;
end
$$;

grant select, insert on commission_rate, project_lead_type to rooftec_app;
grant select, insert, update on commission_line to rooftec_app;
