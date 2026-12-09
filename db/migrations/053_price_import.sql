-- 053: the price import record (A43, plan 1.4c parts 5 and 11) and the links that carry it.
--   price_import: one row per confirmed import: the file's name, its SHA-256 fingerprint (the same file twice is one row, so the second
--   upload changes nothing), who, when, and the row counts. Append-only. It holds no price, no store name and no cell of the file.
--   custom_rate: source 'imported' joins 'typed', with the link to its import row (required when imported, refused otherwise). An imported
--   price fills only a labor line that is a price (LAB-1, LAB-3, LAB-5), never LAB-2, LAB-4 or a customer rate (plan part 5 and part 10).
--   LAB-5 joins the lines a custom price may fill (plan part 4 table). LAB-7 and MAT-2 stay out: neither takes a custom value.
--   price_event: the nullable link to the import that produced it. The source text "store web listing" needs no new value (source is text).
create table price_import (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  file_name text not null check (length(trim(file_name)) between 1 and 255),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  rows_read integer not null check (rows_read >= 0),
  rows_saved integer not null check (rows_saved >= 0),
  rows_refused integer not null check (rows_refused >= 0),
  rows_skipped integer not null check (rows_skipped >= 0),
  imported_by text not null references auth_user ("id"),
  imported_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, sha256),
  constraint price_import_counts check (rows_saved + rows_refused + rows_skipped <= rows_read)
);

-- Who imports: the people who change a supplier price or a labor rate: the Owner or an Admin, the General contractor, and Sales or a
-- Project manager with "Sees internal costs". Crew never. The route refuses a row the person's role may not see.
create function price_import_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin', 'general_contractor']::member_role[])
       and not exists (select 1 from membership m where m.company_id = new.company_id and m.user_id = app_user_id() and m.revoked_at is null
                         and m.role in ('estimator', 'project_manager') and m.internal_cost_grant) then
      raise exception 'only an active Owner/Admin, General contractor, or Sales or a Project manager with "Sees internal costs", records a price import' using errcode = 'insufficient_privilege';
    end if;
  end if;
  new.imported_by := coalesce(app_user_id(), new.imported_by);
  new.imported_at := now();
  return new;
end
$$;

alter table price_import enable row level security;
alter table price_import force row level security;
create policy tenant on price_import using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on price_import to rooftec_app;
create trigger price_import_guard before insert on price_import for each row execute function price_import_guard();
create trigger price_import_append_only before update or delete on price_import for each row execute function append_only();
create trigger price_import_no_truncate before truncate on price_import for each statement execute function append_only();
create trigger price_import_audit after insert on price_import for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on price_import for each statement execute function refuse_link_writes();
revoke all on function price_import_guard() from public;

-- ---------- custom_rate ----------
alter table custom_rate drop constraint custom_rate_constant_id_check;
alter table custom_rate drop constraint custom_rate_source_check;
alter table custom_rate
  add column price_import_id uuid,
  add constraint custom_rate_constant_id_check check (constant_id in ('PRC-1', 'PRC-2', 'LAB-1', 'LAB-2', 'LAB-3', 'LAB-4', 'LAB-5')),
  add constraint custom_rate_source_check check (source in ('typed', 'imported')),
  add constraint custom_rate_import_link check ((source = 'imported') = (price_import_id is not null)),
  add constraint custom_rate_import_lines check (source = 'typed' or constant_id in ('LAB-1', 'LAB-3', 'LAB-5')),
  add constraint custom_rate_import_fk foreign key (company_id, price_import_id) references price_import (company_id, id);

-- ---------- price_event ----------
alter table price_event
  add column price_import_id uuid,
  add constraint price_event_import_fk foreign key (company_id, price_import_id) references price_import (company_id, id);
