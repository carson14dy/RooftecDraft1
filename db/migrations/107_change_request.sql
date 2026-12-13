-- 107: the change request (A36b PR 1, "the record"; brief docs/briefs/a36b-change-orders.md, plan row A36b).
--   * The General contractor (or the Owner or an Admin) prepares a change's scope, quantities and costs on a job whose agreement is executed, and
--     submits it. It holds NO price and NO total: there is no money column of a customer's. A line's cost is the company's own cost, and it is
--     null when unknown (never 0); a quantity is null when unknown (never 0).
--   * Two append-only tables, as the change order's own rows are (026): change_request (what was asked) and change_request_event (what happened
--     to it: submitted, then at most one of returned, withdrawn or priced). A request is never updated or deleted; a new ask is a new row.
--   * The Owner or an Admin prices a request into a change-order version through the existing T15 route (PR 2); the priced event names that version.
--   * The role rules are repeated here, behind the routes (the API and the database say the same, as 037 and 042 do): the writer is an active Owner/Admin
--     or General contractor (the route holds him to the count rule, and 042's job-scope guard holds it here too). Sales, the Project manager and Crew are refused.
-- Unknown is not zero (invariant 6). Errors: RT409 for a conflict with current state, 42501 for what is never allowed.

create table change_request (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  root_version_id uuid not null,                           -- the accepted version of the executed agreement the change would amend
  kind text not null check (kind in ('scope', 'hidden_condition', 'credit')),
  reason text not null check (length(trim(reason)) between 1 and 1000),
  mid_install boolean not null,
  hidden_condition_id uuid,
  lines jsonb not null check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) between 1 and 50),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  created_xact bigint not null,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, root_version_id) references estimate_version (company_id, id),
  foreign key (company_id, hidden_condition_id) references hidden_condition (company_id, id),
  constraint change_request_hidden_kind check ((kind = 'hidden_condition') = (hidden_condition_id is not null))
);
create index change_request_project_idx on change_request (company_id, project_id, created_at);

create function change_request_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v estimate_version%rowtype;
  line jsonb;
  qty numeric;
begin
  if not is_active_member(new.company_id, array['owner_admin', 'general_contractor']::member_role[]) then
    raise exception 'only an active Owner/Admin or General contractor submits a change request' using errcode = 'insufficient_privilege';
  end if;
  select * into v from estimate_version x where x.company_id = new.company_id and x.id = new.root_version_id;
  if not found or v.project_id is distinct from new.project_id then
    raise exception 'a change request names a quote version of its own job' using errcode = 'foreign_key_violation';
  end if;
  if not exists (select 1 from agreement g where g.company_id = new.company_id and g.version_id = new.root_version_id and g.state = 'executed') then
    raise exception 'change_needs_executed_agreement: a change request needs the executed agreement of the version it would amend' using errcode = 'RT409';
  end if;
  if v.state <> 'accepted' or v.amends_id is not null then
    raise exception 'change_needs_accepted_root: a change request names the accepted version of an executed agreement' using errcode = 'RT409';
  end if;
  if new.hidden_condition_id is not null and not exists (
       select 1 from hidden_condition h where h.company_id = new.company_id and h.id = new.hidden_condition_id and h.project_id = new.project_id) then
    raise exception 'a change request names a hidden condition of its own job' using errcode = 'check_violation';
  end if;
  -- Each line: its text, a quantity and unit (or unknown), and the company's cost in whole cents (or unknown). Nothing else, and never a price.
  for line in select e from jsonb_array_elements(new.lines) e loop
    if jsonb_typeof(line) <> 'object'
       or (select array_agg(k order by k) from jsonb_object_keys(line) k) is distinct from array['costCents', 'quantity', 'text', 'unit']
       or jsonb_typeof(line -> 'text') <> 'string' or length(trim(line ->> 'text')) not between 1 and 500
       or jsonb_typeof(line -> 'costCents') not in ('string', 'null')
       or (jsonb_typeof(line -> 'costCents') = 'string' and (line ->> 'costCents') !~ '^(0|[1-9][0-9]{0,14})$')
       or jsonb_typeof(line -> 'quantity') not in ('number', 'null')
       or jsonb_typeof(line -> 'unit') not in ('string', 'null')
       or (jsonb_typeof(line -> 'unit') = 'string' and length(trim(line ->> 'unit')) not between 1 and 20) then
      raise exception 'each change line is a text of 1 to 500 characters, a quantity and unit, and a cost in whole cents; a quantity or cost not known is null, never 0'
        using errcode = 'check_violation';
    end if;
    if jsonb_typeof(line -> 'quantity') = 'number' then
      qty := (line ->> 'quantity')::numeric;
      if qty <= 0 or qty > 1000000 or jsonb_typeof(line -> 'unit') <> 'string' then
        raise exception 'a known quantity is more than 0 and has a unit; one not known is null' using errcode = 'check_violation';
      end if;
    elsif jsonb_typeof(line -> 'unit') <> 'null' then
      raise exception 'a unit goes with a known quantity' using errcode = 'check_violation';
    end if;
  end loop;
  new.created_by := app_user_id();
  new.created_at := now();
  new.created_xact := current_xact();
  return new;
end
$$;
revoke all on function change_request_guard() from public;

-- ---------- change_request_event (append-only): what happened to a request ----------
create table change_request_event (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  change_request_id uuid not null,
  kind text not null check (kind in ('submitted', 'returned', 'withdrawn', 'priced')),
  reason text check (reason is null or length(trim(reason)) between 1 and 1000),
  version_id uuid,
  actor text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, change_request_id) references change_request (company_id, id),
  foreign key (company_id, version_id) references estimate_version (company_id, id),
  constraint change_request_event_reason check (kind <> 'returned' or reason is not null),
  constraint change_request_event_version check ((kind = 'priced') = (version_id is not null))
);
create index change_request_event_request_idx on change_request_event (company_id, change_request_id, created_at);
-- One submitted and one priced event per request, and a version prices one request at most.
create unique index change_request_event_one_submitted on change_request_event (company_id, change_request_id) where kind = 'submitted';
create unique index change_request_event_one_priced on change_request_event (company_id, change_request_id) where kind = 'priced';
create unique index change_request_event_one_version on change_request_event (company_id, version_id) where version_id is not null;

create function change_request_event_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  r change_request%rowtype;
  co change_order%rowtype;
begin
  -- Events of one request are written one at a time, so the order below is read from a settled list.
  perform pg_advisory_xact_lock(hashtextextended('change_request:' || new.change_request_id::text, 0));
  select * into r from change_request x where x.company_id = new.company_id and x.id = new.change_request_id;
  if not found then
    raise exception 'an event belongs to a change request of its own company' using errcode = 'foreign_key_violation';
  end if;
  if new.project_id is distinct from r.project_id then
    raise exception 'an event names its request''s job' using errcode = 'check_violation';
  end if;
  if new.kind = 'submitted' then
    if not is_active_member(new.company_id, array['owner_admin', 'general_contractor']::member_role[]) or app_user_id() is distinct from r.created_by then
      raise exception 'only the active Owner/Admin or General contractor who wrote a change request submits it' using errcode = 'insufficient_privilege';
    end if;
    if r.created_xact is distinct from current_xact() then
      raise exception 'a request is submitted in its own transaction' using errcode = 'insufficient_privilege';
    end if;
  elsif new.kind = 'withdrawn' then
    if not (is_active_member(new.company_id, array['owner_admin']::member_role[])
            or (is_active_member(new.company_id, array['general_contractor']::member_role[]) and app_user_id() = r.created_by)) then
      raise exception 'only the person who submitted a change request, or an active Owner/Admin, withdraws it' using errcode = 'insufficient_privilege';
    end if;
  else
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin returns or prices a change request' using errcode = 'insufficient_privilege';
    end if;
  end if;

  if new.kind = 'submitted' then
    if exists (select 1 from change_request_event e where e.company_id = new.company_id and e.change_request_id = new.change_request_id) then
      raise exception 'change_request_order: a request is submitted once, as its first event' using errcode = 'RT409';
    end if;
  else
    if not exists (select 1 from change_request_event e where e.company_id = new.company_id and e.change_request_id = new.change_request_id and e.kind = 'submitted') then
      raise exception 'change_request_order: the first event of a request is submitted' using errcode = 'RT409';
    end if;
    if exists (select 1 from change_request_event e where e.company_id = new.company_id and e.change_request_id = new.change_request_id
                  and e.kind in ('returned', 'withdrawn', 'priced')) then
      raise exception 'change_request_closed: a returned, withdrawn or priced request has no further event; a new ask is a new request' using errcode = 'RT409';
    end if;
  end if;

  if new.kind = 'priced' then
    select * into co from change_order c where c.company_id = new.company_id and c.version_id = new.version_id;
    if not found then
      raise exception 'a priced event names a change-order version of its own company' using errcode = 'foreign_key_violation';
    end if;
    if co.project_id is distinct from r.project_id or co.root_version_id is distinct from r.root_version_id then
      raise exception 'a priced event names a change of its request''s job and root' using errcode = 'check_violation';
    end if;
  end if;
  new.actor := app_user_id();
  new.created_at := now();
  return new;
end
$$;
revoke all on function change_request_event_guard() from public;

-- A request commits only with its submitted event (the first event, in the request's own transaction).
create function change_request_commit_check() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not exists (select 1 from change_request_event e where e.company_id = new.company_id and e.change_request_id = new.id and e.kind = 'submitted') then
    raise exception 'change_request_unsubmitted: a change request is saved with its submitted event' using errcode = 'RT409';
  end if;
  return null;
end
$$;
revoke all on function change_request_commit_check() from public;

-- ---------- row-level security, the guards, append-only, audit ----------
alter table change_request enable row level security;
alter table change_request force row level security;
create policy tenant on change_request using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
alter table change_request_event enable row level security;
alter table change_request_event force row level security;
create policy tenant on change_request_event using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on change_request to rooftec_app;
grant select, insert on change_request_event to rooftec_app;

-- "a15_" sorts before the tables' own guards, so the one plain reason (not assigned, the count rule of 042) answers first.
create trigger a15_gc_job_scope before insert on change_request for each row execute function gc_job_scope_guard();
create trigger a15_gc_job_scope before insert on change_request_event for each row execute function gc_job_scope_guard();
create trigger change_request_guard before insert on change_request for each row execute function change_request_guard();
create trigger change_request_event_guard before insert on change_request_event for each row execute function change_request_event_guard();
create trigger change_request_append_only before update or delete on change_request for each row execute function append_only();
create trigger change_request_no_truncate before truncate on change_request for each statement execute function append_only();
create trigger change_request_event_append_only before update or delete on change_request_event for each row execute function append_only();
create trigger change_request_event_no_truncate before truncate on change_request_event for each statement execute function append_only();
create trigger change_request_audit after insert on change_request for each row execute function audit_row();
create trigger change_request_event_audit after insert on change_request_event for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on change_request for each statement execute function refuse_link_writes();
create trigger refuse_link_writes before insert or update or delete on change_request_event for each statement execute function refuse_link_writes();
create constraint trigger change_request_commit_check after insert on change_request deferrable initially deferred
  for each row execute function change_request_commit_check();
