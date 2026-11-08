-- T14 (P04; C.3, C.4, C.5, CG11, FX09, invariants 2, 5, 6, 9, 10): the installment schedule bound to an executed
-- agreement. Entered amounts are allowed while MNY-7 is unset; the deposit cap is then "not checked". A schedule is
-- never edited: a change is a new schedule that supersedes the current one.

-- ---------- enums (all five of T14's; later migrations use them) ----------
create type installment_kind as enum ('deposit', 'progress', 'final');  -- PROPOSED (T14): Carson confirms (data-model open item)
create type payment_event_kind as enum ('pending', 'settled', 'failed', 'held_by_mortgagee', 'released_by_mortgagee', 'refund', 'reversal');  -- PROPOSED (T14): Carson confirms (data-model open item)
create type inbound_source as enum ('manual', 'simulated_provider');  -- PROPOSED (T14): Carson confirms (data-model open item)
create type payment_document_kind as enum ('invoice', 'receipt', 'credit_memo');  -- PROPOSED (T14): Carson confirms (data-model open item)
create type payer_type as enum ('homeowner', 'insurer', 'mortgagee');  -- PROPOSED (T14): Carson confirms (data-model open item)

-- ---------- money_pct_half_up ----------
-- Mirrors packages/domain/src/fixed.ts mulDivHalfUp(a, b, d) = (2ab + d) div 2d with d = 1,000,000 (100%). The percent is
-- in Percent units (10% = 100000). Computed in numeric so nothing overflows.
create function money_pct_half_up(p_cents bigint, p_percent bigint) returns bigint
  language plpgsql immutable set search_path = public, pg_temp
  as $$
begin
  if p_cents is null or p_percent is null or p_cents < 0 or p_percent < 0 then
    raise exception 'a percent of money takes two non-negative whole numbers' using errcode = 'check_violation';
  end if;
  return floor((2::numeric * p_cents * p_percent + 1000000) / 2000000)::bigint;
end
$$;
revoke all on function money_pct_half_up(bigint, bigint) from public;
grant execute on function money_pct_half_up(bigint, bigint) to rooftec_app;

-- ---------- payment_schedule ----------
create table payment_schedule (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  agreement_id uuid not null,
  version_id uuid not null,
  schedule_number integer not null check (schedule_number between 1 and 1000),
  supersedes_id uuid,
  contract_cents bigint not null check (contract_cents > 0),
  deposit_rule jsonb not null,                       -- {"rule":"unset"} while MNY-7 is unset; {"cap":"off"}; or {"cap":"on","percent":"<Percent units>","maxCents":"<cents>"}
  cap_check text not null check (cap_check in ('passed', 'no_cap', 'not_checked_mny7_unset')),
  settings_version text not null check (length(trim(settings_version)) between 1 and 100),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  unique (company_id, agreement_id, schedule_number),
  unique (company_id, supersedes_id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  foreign key (company_id, version_id) references estimate_version (company_id, id),
  foreign key (company_id, supersedes_id) references payment_schedule (company_id, id),
  constraint first_or_supersedes check ((schedule_number = 1) = (supersedes_id is null)),
  constraint deposit_rule_shape check (
    deposit_rule = '{"rule":"unset"}'::jsonb
    or deposit_rule = '{"cap":"off"}'::jsonb
    or (jsonb_typeof(deposit_rule) = 'object'
        and (deposit_rule - array['cap', 'percent', 'maxCents']) = '{}'::jsonb
        and deposit_rule ->> 'cap' = 'on'
        and jsonb_typeof(deposit_rule -> 'percent') = 'string'
        and jsonb_typeof(deposit_rule -> 'maxCents') = 'string'
        and case when deposit_rule ->> 'percent' ~ '^[1-9][0-9]{0,6}$' then (deposit_rule ->> 'percent')::bigint <= 1000000 else false end
        and coalesce(deposit_rule ->> 'maxCents' ~ '^[1-9][0-9]{0,15}$', false))),
  constraint cap_check_fits check (
    (deposit_rule = '{"rule":"unset"}'::jsonb) = (cap_check = 'not_checked_mny7_unset')
    and (deposit_rule = '{"cap":"off"}'::jsonb) = (cap_check = 'no_cap'))
);
create index payment_schedule_agreement_idx on payment_schedule (company_id, agreement_id);

create function payment_schedule_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  v_total bigint;
  v_cur_number integer;
  v_cur_id uuid;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin enters an installment schedule' using errcode = 'insufficient_privilege';
  end if;
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a schedule belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  perform lock_quote_chain(a.project_id, a.option_id);
  perform pg_advisory_xact_lock(hashtextextended('pay:' || a.id::text, 0));
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if a.state <> 'executed' then
    raise exception 'not_executed: only an executed agreement takes an installment schedule' using errcode = 'RT409';
  end if;
  if new.project_id <> a.project_id or new.version_id <> a.version_id then
    raise exception 'a schedule is for its agreement''s project and accepted version' using errcode = 'check_violation';
  end if;
  select v.total_cents into v_total from estimate_version v where v.company_id = new.company_id and v.id = new.version_id;
  if new.contract_cents is distinct from v_total then
    raise exception 'the schedule''s contract is its accepted version''s total' using errcode = 'insufficient_privilege';
  end if;
  select s.schedule_number, s.id into v_cur_number, v_cur_id
    from payment_schedule s where s.company_id = new.company_id and s.agreement_id = new.agreement_id
   order by s.schedule_number desc limit 1;
  if not found then
    if new.schedule_number <> 1 or new.supersedes_id is not null then
      raise exception 'schedule_moved: the agreement''s first schedule is number 1' using errcode = 'RT409';
    end if;
  elsif new.schedule_number <> v_cur_number + 1 or new.supersedes_id is distinct from v_cur_id then
    raise exception 'schedule_moved: the agreement''s current schedule is now number %', v_cur_number using errcode = 'RT409';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function payment_schedule_guard() from public;

-- At commit: three installments, one per kind, summing to the contract, and the deposit within the cap when it is on.
create function payment_schedule_commit_check() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v_count integer;
  v_kinds integer;
  v_sum bigint;
  v_deposit bigint;
begin
  select count(*), count(distinct i.kind), coalesce(sum(i.amount_cents), 0), max(i.amount_cents) filter (where i.kind = 'deposit')
    into v_count, v_kinds, v_sum, v_deposit
    from installment i where i.company_id = new.company_id and i.schedule_id = new.id;
  if v_count <> 3 or v_kinds <> 3 then
    raise exception 'a schedule has exactly one deposit, one progress and one final installment' using errcode = 'check_violation';
  end if;
  if v_sum <> new.contract_cents then
    raise exception 'sum_mismatch: the installments add up to % cents but the contract is % cents', v_sum, new.contract_cents using errcode = 'check_violation';
  end if;
  if new.deposit_rule ->> 'cap' = 'on' then
    if v_deposit > least(money_pct_half_up(new.contract_cents, (new.deposit_rule ->> 'percent')::bigint), (new.deposit_rule ->> 'maxCents')::bigint) then
      raise exception 'deposit_over_cap: the deposit is over the cap (the lesser of the percent and the dollar cap)' using errcode = 'RT409';
    end if;
  end if;
  return null;
end
$$;
revoke all on function payment_schedule_commit_check() from public;

create trigger payment_schedule_guard before insert on payment_schedule for each row execute function payment_schedule_guard();
create trigger payment_schedule_append_only before update or delete on payment_schedule for each row execute function append_only();
create trigger payment_schedule_no_truncate before truncate on payment_schedule for each statement execute function append_only();
create trigger payment_schedule_audit after insert on payment_schedule for each row execute function audit_row();
create constraint trigger payment_schedule_commit_check after insert on payment_schedule deferrable initially deferred
  for each row execute function payment_schedule_commit_check();

-- ---------- installment ----------
create table installment (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  schedule_id uuid not null,
  agreement_id uuid not null,
  kind installment_kind not null,
  amount_cents bigint not null check (amount_cents > 0),   -- an entered amount
  due_upon text not null check (length(trim(due_upon)) between 1 and 120),
  due_on date,
  lien_waiver_point text not null check (lien_waiver_point in ('none', 'progress', 'final')),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, schedule_id, kind),
  foreign key (company_id, schedule_id) references payment_schedule (company_id, id),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  -- Mirrors payment-document.ts lienAllowed: a deposit takes none (S39).
  constraint lien_point_fits check (lien_waiver_point = 'none'
    or (kind = 'progress' and lien_waiver_point = 'progress')
    or (kind = 'final' and lien_waiver_point = 'final'))
);

create function installment_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  s payment_schedule%rowtype;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin enters installments' using errcode = 'insufficient_privilege';
  end if;
  select * into s from payment_schedule x where x.company_id = new.company_id and x.id = new.schedule_id;
  if not found then
    raise exception 'an installment belongs to a schedule in its own company' using errcode = 'foreign_key_violation';
  end if;
  if s.created_xact <> current_xact() then
    raise exception 'installments are written with their schedule, in the same transaction' using errcode = 'insufficient_privilege';
  end if;
  if new.agreement_id <> s.agreement_id then
    raise exception 'an installment is for its schedule''s agreement' using errcode = 'check_violation';
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function installment_guard() from public;

create trigger installment_guard before insert on installment for each row execute function installment_guard();
create trigger installment_append_only before update or delete on installment for each row execute function append_only();
create trigger installment_no_truncate before truncate on installment for each statement execute function append_only();
create trigger installment_audit after insert on installment for each row execute function audit_row();

-- ---------- row-level security, grants, link refusal ----------
do $$
declare t text;
begin
  foreach t in array array['payment_schedule', 'installment'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t);
  end loop;
end
$$;
grant select, insert on payment_schedule, installment to rooftec_app;
