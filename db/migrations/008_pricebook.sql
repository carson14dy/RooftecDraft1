-- 008: the manual pricebook (T11, Stage C, P03).
--
-- Rules this file sets up (docs/spec/c-asphalt.md "Manual prices", data-model.md PriceSnapshot; T11 plan D5):
--   * a product sits on one line of the Duration recipe and is sold by that line's package unit, so a
--     mis-mapped product fails to save; its conversion (coverage per package) is entered with a source, except
--     shingles, whose coverage is MAT-2 on the constants page (Dec. 11);
--   * the pilot pricebook holds only the products in use: one active product per recipe line (Dec. 11), and a
--     product keeps its line and unit, and once priced its SKU and coverage (review F4, F24);
--   * prices are append-only events ordered by seq, so no two events tie on a clock. The last good price and
--     the last refresh attempt stay apart (CG7, FX08), and nothing stores "stale" or "current": freshness is
--     computed at read time in packages/domain, and nothing relabels a stale price as current (A4/B4);
--   * a price is never 0 or negative, and a missing price is a missing row, never $0 (invariant 6);
--   * store 3192 is Menards East and is never used (MAT-4, N18-8).
-- Supplier prices and SKUs live only in the app's database, never in git (CLAUDE.md).

create type product_unit as enum ('bundle', 'roll', 'piece', 'box', 'each');
create type recipe_line as enum (
  'shingles', 'starter', 'hip_ridge', 'underlayment', 'ice_water', 'drip_edge', 'vents', 'pipe_boots', 'fasteners');
create type price_event_kind as enum ('observed', 'marked_stale', 'marked_unavailable', 'refresh_attempt');

-- ---------- product ----------
create table product (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  recipe_line recipe_line not null,
  -- Null means "SKU unset". Text, so leading zeros survive (G13).
  sku text check (sku is null or sku ~ '^[0-9A-Za-z][0-9A-Za-z-]{0,39}$'),
  name text not null check (length(trim(name)) > 0),
  package_unit product_unit not null,
  -- Basis units per package (sq ft, LF or each, as the recipe line's basis says); null means unknown.
  coverage numeric(12, 4) check (coverage is null or coverage > 0),
  coverage_source text,
  active boolean not null default true,
  idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 200),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, idempotency_key),
  -- The recipe line's package unit (DURATION_RECIPE in packages/domain/src/recipe.ts; the integration tests
  -- compare the two). A line this list does not name fails, rather than passing as null (review F24).
  constraint line_unit_fits check (
    case recipe_line
      when 'shingles' then package_unit = 'bundle'
      when 'starter' then package_unit = 'bundle'
      when 'hip_ridge' then package_unit = 'bundle'
      when 'underlayment' then package_unit = 'roll'
      when 'ice_water' then package_unit = 'roll'
      when 'drip_edge' then package_unit = 'piece'
      when 'vents' then package_unit = 'each'
      when 'pipe_boots' then package_unit = 'each'
      when 'fasteners' then package_unit = 'box'
      else false
    end),
  constraint shingle_coverage_from_constants check (recipe_line <> 'shingles' or coverage is null),
  constraint coverage_has_source check (coverage is null or length(trim(coalesce(coverage_source, ''))) > 0)
);
create unique index product_one_active_per_line on product (company_id, recipe_line) where active;
-- A SKU names one active product. A retired product keeps its SKU and its prices, so its replacement (a new
-- package under the same SKU) can be added beside it (review F18).
create unique index product_sku_active on product (company_id, sku) where active;

create trigger product_revision before update on product for each row execute function bump_revision();
create trigger product_audit after insert or update or delete on product for each row execute function audit_row();

-- ---------- price_event: append-only ----------
create table price_event (
  seq bigint generated always as identity,            -- ordering with no clock ties
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  product_id uuid not null,
  kind price_event_kind not null,
  price_cents bigint,                                 -- integer cents (S27)
  source text,
  observed_at timestamptz,
  store_label text,                                   -- MAT-3 at entry
  store_ref text,                                     -- MAT-4 at entry; null while unverified
  reason text,
  outcome text,
  idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 200),
  entered_by text not null references auth_user ("id"),
  entered_at timestamptz not null default now(),
  unique (seq),
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, product_id) references product (company_id, id),
  constraint observed_shape check (
    (kind = 'observed' and price_cents is not null and price_cents > 0 and length(trim(coalesce(source, ''))) > 0
       and observed_at is not null and store_label is not null)
    or (kind <> 'observed' and price_cents is null and observed_at is null)),
  constraint flag_reason check (
    kind not in ('marked_stale', 'marked_unavailable') or length(trim(coalesce(reason, ''))) > 0),
  constraint attempt_outcome check (
    (outcome is not null) = (kind = 'refresh_attempt') and (outcome is null or outcome in ('failed', 'no_permitted_source'))),
  constraint observed_not_future check (observed_at is null or observed_at <= entered_at + interval '5 minutes'),
  -- Letters, digits and dashes, and never 3192 with or without leading zeros: everything the domain's
  -- assertStoreRef refuses, so no stored row can fail a read (review F23).
  constraint never_east_store check (store_ref is null or (store_ref ~ '^[0-9A-Za-z-]{1,40}$' and ltrim(store_ref, '0') <> '3192'))
);
create index price_event_product_idx on price_event (company_id, product_id, seq);

-- entered_at is checked against the database clock, since an insert could set it, and observed_not_future
-- compares against it (review F25).
create function price_event_guard() returns trigger
  language plpgsql
  as $$
begin
  if new.entered_at > now() + interval '5 minutes' then
    raise exception 'a price event cannot be entered later than the database clock'
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;
create trigger price_event_guard before insert on price_event for each row execute function price_event_guard();
create trigger price_event_append_only before update or delete on price_event for each row execute function append_only();
create trigger price_event_audit after insert on price_event for each row execute function audit_row();

-- A product never moves to another recipe line or package unit (review F24). Once a price has been observed for
-- it, a recorded SKU or coverage stays as it is, since the price was taken for that package; an unset one may be
-- filled in. Anything else is a new product beside a deactivated one, and the old prices stay where they were
-- taken (review F4). The route says the same with a clearer message.
create function product_guard() returns trigger
  language plpgsql
  as $$
begin
  if new.recipe_line <> old.recipe_line or new.package_unit <> old.package_unit then
    raise exception 'a product keeps its recipe line and package unit: deactivate it and add a new one'
      using errcode = 'check_violation';
  end if;
  if ((old.sku is not null and new.sku is distinct from old.sku) or (old.coverage is not null and new.coverage is distinct from old.coverage))
     and exists (select 1 from price_event e where e.company_id = old.company_id and e.product_id = old.id and e.kind = 'observed') then
    raise exception 'a priced product keeps its SKU and coverage: deactivate it and add a new one'
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;
create trigger product_guard before update on product for each row execute function product_guard();

do $$
declare t text;
begin
  foreach t in array array['product', 'price_event'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = app_company_id()) with check (company_id = app_company_id())', t);
  end loop;
end
$$;

-- No delete on products: a product is deactivated, and its price history stays.
grant select, insert, update on product to rooftec_app;
grant select, insert on price_event to rooftec_app;
