-- 035: names, people, companies and teams (A13; plan 1.4j, rows W39 and W57).
--
-- * team: a company's teams, a small table. Every company has "Team 1" from the day it exists (the design's name for a new
--   company's first team); an Owner/Admin adds and renames teams (the shell's team switcher). Names are 1 to 60 characters,
--   trimmed, and one company holds no two teams with the same name in any letter case.
-- * membership.team_id: the team the person is shown in the header, null for the company's oldest team.
-- * membership.language: the person's language, English by default (W39); it sets the language of every screen for that
--   member (W57). This task stores it and reads it back. The Spanish screens and the setter are A39a and A46.
-- * my_companies(): the companies the signed-in person belongs to, with their display names, for the company switcher.
--   Row-level security shows one company at a time, so this reads the person's own live memberships as the function's owner.
-- * add_company(name): an Owner/Admin starts another company; the person becomes its Owner/Admin and it starts with Team 1.
-- Display names only. The company's legal values (form, legal name, signer) are A18b, not here.

-- ---------- team ----------
create table team (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  name text not null check (name = btrim(name) and length(name) between 1 and 60),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id)
);
create unique index team_name_unique on team (company_id, lower(name));

-- The first team of every company that exists now, before the audit trigger exists: a backfill is not a person's change.
insert into team (company_id, name) select id, 'Team 1' from company;

-- A company is born with its first team (bootstrap, add_company and the tests' seeds all insert a company row).
create function company_first_team() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  insert into team (company_id, name) values (new.id, 'Team 1');
  return null;
end
$$;
create trigger company_first_team after insert on company for each row execute function company_first_team();

-- Teams are added and renamed by an active Owner/Admin only (the owner's own sessions are not request SQL).
create function team_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin adds or renames a team' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'UPDATE' and (new.company_id is distinct from old.company_id) then
    raise exception 'a team stays in its company' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger team_guard before insert or update on team for each row execute function team_guard();

alter table team enable row level security;
alter table team force row level security;
create policy tenant on team using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on team to rooftec_app;
grant update (name) on team to rooftec_app;

create trigger refuse_link_writes before insert or update or delete on team for each statement execute function refuse_link_writes();
create trigger team_revision before update on team for each row execute function bump_revision();
create trigger team_audit after insert or update on team for each row execute function audit_row();

-- ---------- membership: the person's team and language ----------
alter table membership add column language text not null default 'en' check (language in ('en', 'es'));
alter table membership add column team_id uuid;
alter table membership add foreign key (company_id, team_id) references team (company_id, id);

-- ---------- the person's own companies ----------
-- my_companies() and add_company() are security definer and read or write across companies (membership and company are
-- row-level secured per company). They rely on the function owner (the migration owner) bypassing row-level security:
-- a superuser or a BYPASSRLS role. The server checks this at start (server/owner-reach.ts) and says so when it is not.
create function my_companies() returns table (id uuid, name text, role member_role)
  language sql stable security definer set search_path = public, pg_temp
  as $$
    select c.id, c.name, m.role
      from membership m join company c on c.id = m.company_id
     where m.user_id = (select app_user_id()) and m.revoked_at is null
     order by m.created_at, c.id
  $$;
revoke all on function my_companies() from public;
grant execute on function my_companies() to rooftec_app;

-- ---------- adding a company ----------
-- Only an active Owner/Admin of the company the request acts for. The new company's name is the display name (1 to 60
-- characters), and no company the person belongs to has it already, in any letter case (the design's own rule).
create function add_company(p_name text) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_user text := (select app_user_id());
  v_id uuid;
begin
  if v_user is null or not is_active_member((select app_company_id()), array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin adds a company' using errcode = 'insufficient_privilege';
  end if;
  if length(v_name) < 1 or length(v_name) > 60 then
    raise exception 'a company name is 1 to 60 characters' using errcode = 'check_violation';
  end if;
  -- One add or rename of this person's company names at a time: the check below and the insert are not one statement, so
  -- parallel adds of the same name would all pass it. The lock is held to the end of the transaction (the rename routes take
  -- the same lock, server/people.ts).
  perform pg_advisory_xact_lock(hashtextextended('companies:' || v_user, 0));
  if exists (select 1 from my_companies() c where lower(btrim(c.name)) = lower(v_name)) then
    raise exception 'duplicate_name: a company with that name already exists.' using errcode = 'RT409';
  end if;
  insert into company (name) values (v_name) returning id into v_id;
  insert into membership (company_id, user_id, role) values (v_id, v_user, 'owner_admin');
  return v_id;
end
$$;
revoke all on function add_company(text) from public;
grant execute on function add_company(text) to rooftec_app;
