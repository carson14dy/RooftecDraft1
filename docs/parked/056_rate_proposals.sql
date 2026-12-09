-- 056: Sales rate proposals (A43; plan W23; coordinator ruling 2026-12-09). PARKED: this whole file is proposal-only and may be moved to
-- a parked branch as it is. Nothing else in 053-055 depends on it. A Sales change to PRC-1 or PRC-2 is a proposal that prices nothing until
-- the Owner or an Admin accepts it. A separate append-only event table keeps custom_rate's history and current-value reads as they are.
create table rate_proposal (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  proposal_id uuid not null,                 -- the id of the 'proposed' row; a 'proposed' row names itself
  kind text not null check (kind in ('proposed', 'accepted', 'returned', 'withdrawn')),
  constant_id text not null check (constant_id in ('PRC-1', 'PRC-2')),
  value_after text,                          -- the proposed dollar value (proposed rows only)
  reason text,                               -- why it was returned (returned rows only)
  custom_rate_id uuid,                       -- the custom_rate row written by the acceptance (accepted rows only)
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  -- no foreign key to custom_rate: it would make "truncate custom_rate" fail before the append-only guard; the guard checks the row instead
  constraint rate_proposal_shape check (
    (kind = 'proposed' and proposal_id = id and value_after ~ '^[1-9][0-9]*(\.[0-9]{2})?$|^0\.[0-9]{2}$' and reason is null and custom_rate_id is null)
    or (kind = 'accepted' and proposal_id <> id and value_after is null and reason is null and custom_rate_id is not null)
    or (kind = 'returned' and proposal_id <> id and value_after is null and length(trim(coalesce(reason, ''))) > 0 and custom_rate_id is null)
    or (kind = 'withdrawn' and proposal_id <> id and value_after is null and reason is null and custom_rate_id is null))
);
create index rate_proposal_head on rate_proposal (company_id, proposal_id, seq);
create index rate_proposal_line on rate_proposal (company_id, constant_id, seq desc);

-- The guard reads the proposal's earlier rows, so it runs with the owner's rights (the runtime role may not read the table directly, 055).
-- The company is filtered explicitly, and row-level security is forced for the owner too.
create function rate_proposal_guard() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  p rate_proposal%rowtype;
  cr custom_rate%rowtype;
begin
  -- Request SQL runs under SET LOCAL ROLE rooftec_app (server/db.ts); the owner's own sessions (migrations, setup) are not checked,
  -- as in the other guards. current_user is the owner inside a security definer function, so the setting is read instead.
  if current_setting('role', true) is distinct from 'rooftec_app' then
    return new;
  end if;
  new.created_by := coalesce(app_user_id(), new.created_by);
  new.created_at := now();
  if new.kind = 'proposed' then
    if not is_active_member(new.company_id, array['estimator']::member_role[]) then
      raise exception 'only Sales propose a customer base rate; the Owner, an Admin or a Project manager change it directly' using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;
  select * into p from rate_proposal r where r.company_id = new.company_id and r.id = new.proposal_id and r.kind = 'proposed';
  if not found or p.constant_id <> new.constant_id then
    raise exception 'no such proposal for this rate' using errcode = 'check_violation';
  end if;
  if exists (select 1 from rate_proposal r where r.company_id = new.company_id and r.proposal_id = new.proposal_id and r.kind <> 'proposed') then
    raise exception 'this proposal already has its decision' using errcode = 'check_violation';
  end if;
  if new.kind = 'withdrawn' then
    if p.created_by is distinct from app_user_id() or not is_active_member(new.company_id, array['estimator']::member_role[]) then
      raise exception 'only the Sales person who proposed it withdraws a proposal' using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin accepts or returns a proposal' using errcode = 'insufficient_privilege';
  end if;
  if new.kind = 'accepted' then
    select * into cr from custom_rate c where c.company_id = new.company_id and c.id = new.custom_rate_id;
    if not found or cr.constant_id <> p.constant_id or cr.value_after is distinct from p.value_after or cr.source <> 'typed' then
      raise exception 'an accepted proposal names the custom price written with its value' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end
$$;


do $$
begin
  execute 'alter table rate_proposal enable row level security';
  execute 'alter table rate_proposal force row level security';
  execute 'create policy tenant on rate_proposal using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))';
  execute 'grant select, insert on rate_proposal to rooftec_app';
  execute 'create trigger rate_proposal_guard before insert on rate_proposal for each row execute function rate_proposal_guard()';
  execute 'create trigger rate_proposal_append_only before update or delete on rate_proposal for each row execute function append_only()';
  execute 'create trigger rate_proposal_no_truncate before truncate on rate_proposal for each statement execute function append_only()';
  execute 'create trigger rate_proposal_audit after insert on rate_proposal for each row execute function audit_row()';
  execute 'create trigger refuse_link_writes before insert or update or delete on rate_proposal for each statement execute function refuse_link_writes()';
end
$$;
revoke all on function rate_proposal_guard() from public;

create view rate_proposal_visible as
  select r.seq, r.id, r.company_id, r.proposal_id, r.kind, r.constant_id, r.value_after, r.reason, r.custom_rate_id, r.created_by, r.created_at
    from rate_proposal r
   where can_read_customer_rates(r.company_id);
grant select on rate_proposal_visible to rooftec_app;
revoke select on rate_proposal from rooftec_app;
