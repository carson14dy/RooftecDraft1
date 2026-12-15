-- 230 (owner6): a customer's written notice sent after every cancellation window that can be shown to have ended is a late cancellation
-- request, not a cancellation (Carson's answer 2 of 2026-12-15; docs/briefs/owner6-late-cancellation.md). Two append-only tables:
--   cancellation_request   the notice as the Owner recorded it: when the customer sent it, when it arrived, how, the postmark, the note and
--                          file, the Owner's statement about an insurer's denial (SDCL 37-24-51's second trigger, which the app stores no
--                          record of), and why the domain called it late (a reason code). The agreement stays executed.
--   cancellation_decision  the Owner's answer: 'release' (the agreement is cancelled in the same transaction through the cancellation
--                          route's own writes; costs_kept_cents is a record only, null = not stated, never 0 by default) or 'hold' (the
--                          agreement stays executed). A held request may be released later; a released one takes no further decision.
-- A request is open until it has a decision: a second request is refused while one is open; after a hold a new one is allowed.
-- Both tables: no update, delete or truncate; row-level security by company; audit_row; only an active Owner/Admin writes.
create table cancellation_request (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  agreement_id uuid not null,
  sent_at timestamptz not null,
  received_at timestamptz not null,
  method cancellation_method not null,
  postmark_unreadable boolean not null default false,
  note text check (note is null or length(trim(note)) between 1 and 500),
  file_id uuid,
  insurer_denial text check (insurer_denial is null or insurer_denial in ('none_within_72_hours', 'denied_within_72_hours')),
  why text not null check (why in ('sent_after_both_windows', 'sent_after_both_windows_no_insurer_denial')),
  recorded_by text not null references auth_user ("id"),
  recorded_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, agreement_id) references agreement (company_id, id),
  foreign key (company_id, file_id) references agreement_return_file (company_id, id),
  constraint cancellation_request_order check (received_at >= sent_at),
  -- a late request is proven late: a readable postmark, no denial given, and the Owner's statement when the storm notice was required
  constraint cancellation_request_proven check (
    not postmark_unreadable and insurer_denial is distinct from 'denied_within_72_hours'
    and (why = 'sent_after_both_windows' or insurer_denial = 'none_within_72_hours'))
);
create index cancellation_request_agreement_idx on cancellation_request (company_id, agreement_id, seq);

create table cancellation_decision (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  request_id uuid not null,
  decision text not null check (decision in ('release', 'hold')),
  costs_kept_cents bigint check (costs_kept_cents is null or costs_kept_cents >= 0),
  note text check (note is null or length(trim(note)) between 1 and 500),
  decided_by text not null references auth_user ("id"),
  decided_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, request_id) references cancellation_request (company_id, id),
  -- costs kept are a record of a release; a hold keeps nothing
  constraint cancellation_decision_costs check (decision = 'release' or costs_kept_cents is null)
);
create index cancellation_decision_request_idx on cancellation_decision (company_id, request_id, seq);

create function cancellation_request_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  a agreement%rowtype;
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin records a late cancellation request' using errcode = 'insufficient_privilege';
    end if;
  end if;
  select * into a from agreement x where x.company_id = new.company_id and x.id = new.agreement_id;
  if not found then
    raise exception 'a request belongs to an agreement in its own company' using errcode = 'foreign_key_violation';
  end if;
  if a.state <> 'executed' then
    raise exception 'not_executed: a late cancellation request is recorded on an executed agreement only' using errcode = 'RT409';
  end if;
  if new.sent_at > now() or new.received_at > now() then
    raise exception 'a request''s stated times cannot be in the future' using errcode = 'check_violation';
  end if;
  if new.file_id is not null and not exists (
       select 1 from agreement_return_file f where f.company_id = new.company_id and f.id = new.file_id and f.agreement_id = new.agreement_id and f.purpose = 'cancellation') then
    raise exception 'a request''s file is one returned for this agreement''s cancellation' using errcode = 'check_violation';
  end if;
  if exists (select 1 from cancellation_request r where r.company_id = new.company_id and r.agreement_id = new.agreement_id
               and not exists (select 1 from cancellation_decision d where d.company_id = r.company_id and d.request_id = r.id)) then
    raise exception 'request_pending: a late cancellation request on this agreement has no decision yet' using errcode = 'RT409';
  end if;
  new.recorded_by := coalesce(app_user_id(), new.recorded_by);
  new.recorded_at := now();
  return new;
end
$$;

create function cancellation_decision_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  r cancellation_request%rowtype;
  a agreement%rowtype;
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin decides a late cancellation request' using errcode = 'insufficient_privilege';
    end if;
  end if;
  select * into r from cancellation_request x where x.company_id = new.company_id and x.id = new.request_id;
  if not found then
    raise exception 'a decision belongs to a request in its own company' using errcode = 'foreign_key_violation';
  end if;
  if exists (select 1 from cancellation_decision d where d.company_id = new.company_id and d.request_id = new.request_id and d.decision = 'release') then
    raise exception 'already_released: this request was released and takes no further decision' using errcode = 'RT409';
  end if;
  select * into a from agreement x where x.company_id = r.company_id and x.id = r.agreement_id;
  if new.decision = 'hold' then
    if a.state <> 'executed' then
      raise exception 'not_executed: only a request on an executed agreement takes a decision' using errcode = 'RT409';
    end if;
  else
    -- A release is the cancellation itself: the agreement moved to cancelled in this transaction, from this request's stated values.
    if a.state <> 'cancelled' or a.cancelled_xact is distinct from current_xact()
       or a.cancellation_sent_at is distinct from r.sent_at or a.cancellation_received_at is distinct from r.received_at
       or a.cancellation_method is distinct from r.method then
      raise exception 'a release cancels the agreement in the same transaction, from the request''s own times and method' using errcode = 'insufficient_privilege';
    end if;
  end if;
  new.decided_by := coalesce(app_user_id(), new.decided_by);
  new.decided_at := now();
  return new;
end
$$;

alter table cancellation_request enable row level security;
alter table cancellation_request force row level security;
create policy tenant on cancellation_request using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on cancellation_request to rooftec_app;
create trigger cancellation_request_guard before insert on cancellation_request for each row execute function cancellation_request_guard();
create trigger cancellation_request_append_only before update or delete on cancellation_request for each row execute function append_only();
create trigger cancellation_request_no_truncate before truncate on cancellation_request for each statement execute function append_only();
create trigger cancellation_request_audit after insert on cancellation_request for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on cancellation_request for each statement execute function refuse_link_writes();

alter table cancellation_decision enable row level security;
alter table cancellation_decision force row level security;
create policy tenant on cancellation_decision using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on cancellation_decision to rooftec_app;
create trigger cancellation_decision_guard before insert on cancellation_decision for each row execute function cancellation_decision_guard();
create trigger cancellation_decision_append_only before update or delete on cancellation_decision for each row execute function append_only();
create trigger cancellation_decision_no_truncate before truncate on cancellation_decision for each statement execute function append_only();
create trigger cancellation_decision_audit after insert on cancellation_decision for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on cancellation_decision for each statement execute function refuse_link_writes();

revoke all on function cancellation_request_guard() from public;
revoke all on function cancellation_decision_guard() from public;
