-- T14 (C.3, C.4, CG11, invariants 5, 9, 10): an inbound record per delivered payment event (a manual entry or the
-- simulated provider), identified by source and event id; a payment row applies it once; only manual settled rows
-- count as collected. Held, pending, failed and simulated rows never do. "Applied" is never stored: an inbound row is
-- applied when a payment row names it.

-- ---------- inbound_event ----------
create table inbound_event (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  agreement_id uuid not null,
  source inbound_source not null,
  event_id text not null check (length(event_id) between 8 and 200),            -- manual: the request's idempotency key
  payload_canonical text not null check (length(payload_canonical) between 2 and 4000),
  payload_sha256 text not null,
  capability_mode capability_mode not null check (capability_mode in ('simulated', 'manual')),  -- no live provider (MNY-8 off)
  conflicts_with_id uuid,                                                        -- the first delivery this one disagrees with
  received_by text not null references auth_user ("id"),
  received_at timestamptz not null default now(),
  received_xact bigint not null,
  received_while_executed boolean not null default false,                       -- set by the guard from the agreement's state; never the client's
  unique (company_id, id),
  unique (company_id, source, event_id, payload_sha256),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  foreign key (company_id, conflicts_with_id) references inbound_event (company_id, id),
  constraint payload_hash check (payload_sha256 = encode(sha256(convert_to(payload_canonical, 'UTF8')), 'hex')),
  constraint source_mode check ((source = 'manual') = (capability_mode = 'manual'))
);
-- Invariant 9: one original delivery per source and event id; a different payload is kept as a conflict that names it.
create unique index inbound_event_one_original on inbound_event (company_id, source, event_id) where conflicts_with_id is null;
create index inbound_event_agreement_idx on inbound_event (company_id, agreement_id);

create function inbound_event_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  p jsonb;
  v_kind text;
  o inbound_event%rowtype;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin records an inbound payment event' using errcode = 'insufficient_privilege';
  end if;
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'an inbound event belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if new.project_id <> a.project_id then
    raise exception 'an inbound event is for its agreement''s project' using errcode = 'check_violation';
  end if;
  begin
    p := new.payload_canonical::jsonb;
  exception when others then
    raise exception 'the inbound payload is not JSON' using errcode = 'check_violation';
  end;
  v_kind := case when jsonb_typeof(p) = 'object' then p ->> 'kind' end;
  if v_kind is null or not (v_kind = any (enum_range(null::payment_event_kind)::text[])) then
    raise exception 'the inbound payload is an object with a payment event kind' using errcode = 'check_violation';
  end if;
  if not (a.state = 'executed' or (a.state = 'cancelled' and v_kind in ('refund', 'reversal'))) then
    raise exception 'not_executed: payments are recorded on an executed agreement' using errcode = 'RT409';
  end if;
  -- Only the free-text fields: a UUID can end in 12 digits, so the whole payload is never tested.
  if coalesce(p ->> 'tender', '') ~ '[0-9]{12,}' or coalesce(p ->> 'reference', '') ~ '[0-9]{12,}' or coalesce(p ->> 'eventId', '') ~ '[0-9]{12,}' then
    raise exception 'card_like: 12 or more digits in a row are refused: they could be a card number. Enter only the last four digits.' using errcode = 'check_violation';
  end if;
  if new.source = 'simulated_provider' and p ->> 'eventId' is distinct from new.event_id then
    raise exception 'a simulated delivery''s event id is the one in its payload' using errcode = 'check_violation';
  end if;
  if new.conflicts_with_id is not null then
    select * into o from inbound_event x where x.company_id = new.company_id and x.id = new.conflicts_with_id;
    if not found or o.source <> new.source or o.event_id <> new.event_id or o.payload_sha256 = new.payload_sha256 or o.conflicts_with_id is not null or o.agreement_id <> new.agreement_id then
      raise exception 'a conflict names the original delivery of the same event with a different payload' using errcode = 'check_violation';
    end if;
  end if;
  new.received_by := app_user_id();
  new.received_at := now();
  new.received_xact := current_xact();
  -- Recorded on the row: a payment received while the agreement was executed still applies after a cancellation.
  new.received_while_executed := (a.state = 'executed');
  return new;
end
$$;
revoke all on function inbound_event_guard() from public;

create trigger inbound_event_guard before insert on inbound_event for each row execute function inbound_event_guard();
create trigger inbound_event_append_only before update or delete on inbound_event for each row execute function append_only();
create trigger inbound_event_no_truncate before truncate on inbound_event for each statement execute function append_only();
create trigger inbound_event_audit after insert on inbound_event for each row execute function audit_row();

-- ---------- payment_event ----------
create table payment_event (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  agreement_id uuid not null,
  schedule_id uuid not null,
  inbound_event_id uuid not null,
  kind payment_event_kind not null,
  amount_cents bigint not null check (amount_cents > 0),                          -- refunds are positive, with their kind
  installment_kind installment_kind,
  relates_to_id uuid,
  payer_type payer_type not null,
  payer_contact_id uuid,
  occurred_on date not null,
  tender text check (tender is null or (length(trim(tender)) between 1 and 60 and tender !~ '[0-9]{12,}')),
  reference text check (reference is null or (length(reference) between 1 and 120 and reference !~ '[0-9]{12,}')),
  capability_mode capability_mode not null check (capability_mode in ('simulated', 'manual')),
  recorded_by text not null references auth_user ("id"),
  recorded_at timestamptz not null default now(),
  recorded_xact bigint not null,
  unique (company_id, id),
  unique (company_id, inbound_event_id),                                          -- one application per inbound event
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  foreign key (company_id, schedule_id) references payment_schedule (company_id, id),
  foreign key (company_id, inbound_event_id) references inbound_event (company_id, id),
  foreign key (company_id, relates_to_id) references payment_event (company_id, id),
  foreign key (company_id, payer_contact_id) references project_contact (company_id, id),
  -- Mirrors the domain's checkShape.
  constraint event_shape check (
    (kind in ('pending', 'held_by_mortgagee') and installment_kind is not null and relates_to_id is null)
    or (kind = 'settled' and (installment_kind is null) <> (relates_to_id is null))
    or (kind in ('failed', 'released_by_mortgagee', 'refund', 'reversal') and relates_to_id is not null and installment_kind is null))
);
-- The last layer behind the guard: one resolution and one reversal per related row.
create unique index payment_event_one_resolution on payment_event (company_id, relates_to_id) where kind in ('settled', 'failed', 'released_by_mortgagee');
create unique index payment_event_one_reversal on payment_event (company_id, relates_to_id) where kind = 'reversal';
create index payment_event_agreement_idx on payment_event (company_id, agreement_id);

-- ---------- functions ----------
-- The installment a row is for: its own, or the one it relates to, walking up (at most 5 steps).
create function payment_event_installment(p_company uuid, p_event uuid) returns installment_kind
  language plpgsql stable set search_path = public, pg_temp
  as $$
declare
  v_id uuid := p_event;
  v_kind installment_kind;
  v_next uuid;
  v_found boolean;
begin
  for i in 1..5 loop
    select e.installment_kind, e.relates_to_id, true into v_kind, v_next, v_found
      from payment_event e where e.company_id = p_company and e.id = v_id;
    if v_found is not true then
      raise exception 'a payment event walks up to a recorded row' using errcode = 'check_violation';
    end if;
    if v_kind is not null then
      return v_kind;
    end if;
    if v_next is null then
      exit;
    end if;
    v_id := v_next;
  end loop;
  raise exception 'a payment event reaches an installment within 5 steps' using errcode = 'check_violation';
end
$$;
revoke all on function payment_event_installment(uuid, uuid) from public;
grant execute on function payment_event_installment(uuid, uuid) to rooftec_app;

-- Collected: manual settled rows less refunds and reversals. Pending, failed, held, released and simulated rows never count.
create function money_collected(p_company uuid, p_agreement uuid) returns bigint
  language sql stable set search_path = public, pg_temp
  as $$
    select coalesce(sum(case e.kind when 'settled' then e.amount_cents when 'refund' then -e.amount_cents when 'reversal' then -e.amount_cents else 0 end), 0)::bigint
      from payment_event e
     where e.company_id = p_company and e.agreement_id = p_agreement and e.capability_mode = 'manual'
  $$;
revoke all on function money_collected(uuid, uuid) from public;
grant execute on function money_collected(uuid, uuid) to rooftec_app;

-- Paid toward one installment kind, over the schedule's whole agreement: a supersede does not reset payments.
create function installment_paid_cents(p_company uuid, p_schedule uuid, p_kind installment_kind) returns bigint
  language sql stable set search_path = public, pg_temp
  as $$
    select coalesce(sum(case e.kind when 'settled' then e.amount_cents else -e.amount_cents end), 0)::bigint
      from payment_schedule s
      join payment_event e on e.company_id = s.company_id and e.agreement_id = s.agreement_id
     where s.company_id = p_company and s.id = p_schedule
       and e.capability_mode = 'manual' and e.kind in ('settled', 'refund', 'reversal')
       and payment_event_installment(e.company_id, e.id) = p_kind
  $$;
revoke all on function installment_paid_cents(uuid, uuid, installment_kind) from public;
grant execute on function installment_paid_cents(uuid, uuid, installment_kind) to rooftec_app;

-- ---------- payment_event guard ----------
-- Mirrors packages/domain/src/payment-events.ts applicability(); each RT409 code is the domain's ApplyWait name.
create function payment_event_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
  ib inbound_event%rowtype;
  p jsonb;
  s payment_schedule%rowtype;
  rel payment_event%rowtype;
  v_resolved boolean;
  v_reversed boolean;
  v_released boolean;
  v_refunds bigint;
  v_inst installment_kind;
  v_cap bigint;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin records a payment' using errcode = 'insufficient_privilege';
  end if;
  select * into ib from inbound_event x where x.company_id = new.company_id and x.id = new.inbound_event_id;
  if not found then
    raise exception 'a payment applies an inbound event in its own company' using errcode = 'foreign_key_violation';
  end if;
  if ib.conflicts_with_id is not null then
    raise exception 'a conflicting delivery never applies; it waits for reconciliation' using errcode = 'insufficient_privilege';
  end if;
  if new.agreement_id <> ib.agreement_id or new.project_id <> ib.project_id then
    raise exception 'a payment is for its inbound event''s agreement and project' using errcode = 'check_violation';
  end if;
  -- The mode check comes before the equality check so that a live mode reads as the shape refusal it is (MNY-8 off).
  if new.capability_mode not in ('simulated', 'manual') then
    raise exception 'a payment is manual or simulated; no live provider is on' using errcode = 'check_violation';
  end if;
  if new.capability_mode <> ib.capability_mode then
    raise exception 'a payment has its inbound event''s capability mode' using errcode = 'insufficient_privilege';
  end if;

  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  perform lock_quote_chain(a.project_id, a.option_id);
  perform pg_advisory_xact_lock(hashtextextended('pay:' || a.id::text, 0));
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not (a.state = 'executed' or (a.state = 'cancelled' and (new.kind in ('refund', 'reversal') or ib.received_while_executed))) then
    raise exception 'not_executed: payments are recorded on an executed agreement' using errcode = 'RT409';
  end if;

  p := ib.payload_canonical::jsonb;
  if p ->> 'kind' is distinct from new.kind::text
     or p -> 'amount' ->> '$n' is distinct from new.amount_cents::text
     or p ->> 'installment' is distinct from new.installment_kind::text
     or p ->> 'relatesTo' is distinct from new.relates_to_id::text
     or p ->> 'payerType' is distinct from new.payer_type::text
     or p ->> 'occurredOn' is distinct from to_char(new.occurred_on, 'YYYY-MM-DD')
     or (ib.source = 'manual' and (p ->> 'tender' is distinct from new.tender
                                   or p ->> 'reference' is distinct from new.reference
                                   or p ->> 'payerContactId' is distinct from new.payer_contact_id::text))
     or (ib.source <> 'manual' and (new.tender is not null or new.reference is not null or new.payer_contact_id is not null)) then
    raise exception 'a payment row is exactly its inbound event''s payload' using errcode = 'insufficient_privilege';
  end if;

  select * into s from payment_schedule x where x.company_id = new.company_id and x.agreement_id = new.agreement_id
   order by x.schedule_number desc limit 1;
  if not found then
    raise exception 'no_schedule: enter the installment schedule first' using errcode = 'RT409';
  end if;
  if new.schedule_id <> s.id then
    raise exception 'a payment is on the agreement''s current schedule' using errcode = 'check_violation';
  end if;

  if new.payer_contact_id is not null and not exists (
       select 1 from project_contact pc where pc.company_id = new.company_id and pc.id = new.payer_contact_id and pc.project_id = a.project_id) then
    raise exception 'the payer is a contact on the agreement''s project' using errcode = 'check_violation';
  end if;

  if new.relates_to_id is not null then
    select * into rel from payment_event x where x.company_id = new.company_id and x.agreement_id = new.agreement_id and x.id = new.relates_to_id;
    if not found then
      raise exception 'related_event: the event this one relates to is not recorded yet' using errcode = 'RT409';
    end if;
    if rel.capability_mode <> new.capability_mode then
      raise exception 'mode_mismatch: a manual row and a simulated row never relate to each other' using errcode = 'RT409';
    end if;
    select exists (select 1 from payment_event x where x.company_id = new.company_id and x.relates_to_id = rel.id and x.kind in ('settled', 'failed')),
           exists (select 1 from payment_event x where x.company_id = new.company_id and x.relates_to_id = rel.id and x.kind = 'reversal'),
           exists (select 1 from payment_event x where x.company_id = new.company_id and x.relates_to_id = rel.id and x.kind = 'released_by_mortgagee'),
           coalesce((select sum(x.amount_cents) from payment_event x where x.company_id = new.company_id and x.relates_to_id = rel.id and x.kind = 'refund'), 0)
      into v_resolved, v_reversed, v_released, v_refunds;
    if new.kind = 'failed' then
      if rel.kind <> 'pending' then
        raise exception 'wrong_related_kind: a failure relates to a pending payment' using errcode = 'RT409';
      end if;
      if v_resolved then
        raise exception 'already_resolved: that payment already has its outcome' using errcode = 'RT409';
      end if;
      if new.amount_cents <> rel.amount_cents then
        raise exception 'amount_mismatch: the amount differs from the payment it relates to' using errcode = 'RT409';
      end if;
    elsif new.kind = 'settled' then
      if rel.kind not in ('pending', 'released_by_mortgagee') then
        raise exception 'wrong_related_kind: a settlement relates to a pending or released payment' using errcode = 'RT409';
      end if;
      if v_resolved then
        raise exception 'already_resolved: that payment already has its outcome' using errcode = 'RT409';
      end if;
      if new.amount_cents <> rel.amount_cents then
        raise exception 'amount_mismatch: the amount differs from the payment it relates to' using errcode = 'RT409';
      end if;
    elsif new.kind = 'released_by_mortgagee' then
      if rel.kind <> 'held_by_mortgagee' then
        raise exception 'wrong_related_kind: a release relates to a held payment' using errcode = 'RT409';
      end if;
      if v_released then
        raise exception 'already_resolved: that hold is already released' using errcode = 'RT409';
      end if;
      if new.amount_cents <> rel.amount_cents then
        raise exception 'amount_mismatch: the amount differs from the payment it relates to' using errcode = 'RT409';
      end if;
    elsif new.kind = 'refund' then
      if rel.kind <> 'settled' then
        raise exception 'wrong_related_kind: a refund relates to a settled payment' using errcode = 'RT409';
      end if;
      if v_reversed then
        raise exception 'already_reversed: that payment is already reversed' using errcode = 'RT409';
      end if;
      if v_refunds + new.amount_cents > rel.amount_cents then
        raise exception 'exceeds_settled: refunds would exceed the settled amount' using errcode = 'RT409';
      end if;
    elsif new.kind = 'reversal' then
      if rel.kind <> 'settled' then
        raise exception 'wrong_related_kind: a reversal relates to a settled payment' using errcode = 'RT409';
      end if;
      if v_reversed then
        raise exception 'already_reversed: that payment is already reversed' using errcode = 'RT409';
      end if;
      if new.amount_cents <> rel.amount_cents - v_refunds then
        raise exception 'reversal_not_full: a reversal takes back the whole remaining amount' using errcode = 'RT409';
      end if;
    end if;
  end if;

  -- Deposit cap (FX09-f): settled manual deposits stay within the lesser of the percent and the dollar cap, when it is on.
  if new.kind = 'settled' and new.capability_mode = 'manual' and s.deposit_rule ->> 'cap' = 'on' then
    v_inst := coalesce(new.installment_kind, payment_event_installment(new.company_id, new.relates_to_id));
    if v_inst = 'deposit' then
      v_cap := least(money_pct_half_up(s.contract_cents, (s.deposit_rule ->> 'percent')::bigint), (s.deposit_rule ->> 'maxCents')::bigint);
      if installment_paid_cents(new.company_id, s.id, 'deposit') + new.amount_cents > v_cap then
        raise exception 'deposit_over_cap: the deposit would pass the cap (the lesser of the percent and the dollar cap)' using errcode = 'RT409';
      end if;
    end if;
  end if;

  new.recorded_by := app_user_id();
  new.recorded_at := now();
  new.recorded_xact := current_xact();
  return new;
end
$$;
revoke all on function payment_event_guard() from public;

create trigger payment_event_guard before insert on payment_event for each row execute function payment_event_guard();
create trigger payment_event_append_only before update or delete on payment_event for each row execute function append_only();
create trigger payment_event_no_truncate before truncate on payment_event for each statement execute function append_only();
create trigger payment_event_audit after insert on payment_event for each row execute function audit_row();

-- ---------- row-level security, grants, link refusal ----------
do $$
declare t text;
begin
  foreach t in array array['inbound_event', 'payment_event'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t);
  end loop;
end
$$;
grant select, insert on inbound_event, payment_event to rooftec_app;
