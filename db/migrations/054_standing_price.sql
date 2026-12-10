-- 054: standing prices (A43; plan 1.4c, N18-9).
--
-- standing_price: a price the company stands behind that is not a product or a rate (for example an emergency tarp). Append-only history
--   of what the Owner or an Admin entered. A record only: no pricing code reads it (N18-9 is still open for Carson). Read and written by the
--   Owner or an Admin, in the database too; nobody else sees a row (the General contractor never gets a standing price).

create table standing_price (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  label text not null check (length(trim(label)) between 1 and 120),
  amount_cents bigint check (amount_cents is null or amount_cents > 0),  -- null: unknown, never zero
  note text,
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id)
);
create index standing_price_head on standing_price (company_id, lower(label), seq desc);

create function standing_price_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE')
     and not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin enters a standing price' using errcode = 'insufficient_privilege';
  end if;
  new.created_by := coalesce(app_user_id(), new.created_by);
  new.created_at := now();
  return new;
end
$$;

do $$
declare t text;
begin
  foreach t in array array['standing_price'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
    execute format('grant select, insert on %I to rooftec_app', t);
    execute format('create trigger %I before insert on %I for each row execute function %I()', t || '_guard', t, t || '_guard');
    execute format('create trigger %I before update or delete on %I for each row execute function append_only()', t || '_append_only', t);
    execute format('create trigger %I before truncate on %I for each statement execute function append_only()', t || '_no_truncate', t);
    execute format('create trigger %I after insert on %I for each row execute function audit_row()', t || '_audit', t);
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t);
  end loop;
end
$$;
revoke all on function standing_price_guard() from public;
