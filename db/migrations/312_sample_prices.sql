-- 312: SAMPLE prices (sample 2c; docs/changes/2026-12-16-sample2-prices.md).
-- Carson, 2026-12-16: "SAMPLE prices (Recommended)": made-up prices used only on sample jobs, labelled SAMPLE wherever they show, never on a real
-- job or a real customer document, never written into constants.md as Carson's rates. A quote version pins price-book rows by foreign key
-- (estimate_version_price_event, 009), so the sample product prices are real price-book rows, tagged here.
--   * sample: a boolean on product and price_event. A product is tagged at insert from the transaction-local setting rooftec_sample.add (the
--     310 trigger, sample_tag(); forced: a supplied value is ignored) and fixed after (sample_fixed()). A price event takes its PRODUCT's tag,
--     never the header's, so a price entered without the header can never land on a sample product as a real price, nor the reverse.
--   * one active product per recipe line, and one active product per SKU, now hold within each kind (real, sample): the two indexes keep
--     their names (008) and gain `sample` in the key. A real company's book and the sample book therefore never collide.
--   * the sample settings (server/sample-prices.ts) carry a "sample-" version. A quote version whose constants_version starts "sample-" is
--     refused on a project that is not a sample, and a price event that is a sample is refused on a quote version of a project that is not a
--     sample (RT409 sample_price_on_real_job). Both are one-way: a sample job may still price from a real row only through the app's own
--     resolver, which never loads one for it.
-- sample_purge() (310) is NOT redefined here. Migration 311 makes it seed every table with a `sample` boolean column, so these rows are purged
-- with the rest once 311 is applied.

alter table product add column sample boolean not null default false;
alter table price_event add column sample boolean not null default false;

create trigger product_00_sample_tag before insert on product for each row execute function sample_tag();
create trigger product_sample_fixed before update on product for each row when (old.sample is distinct from new.sample) execute function sample_fixed();

create function price_event_sample_tag() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  new.sample := coalesce((select p.sample from product p where p.company_id = new.company_id and p.id = new.product_id), false);
  return new;
end
$$;
create trigger price_event_00_sample_tag before insert on price_event for each row execute function price_event_sample_tag();

drop index product_one_active_per_line;
create unique index product_one_active_per_line on product (company_id, recipe_line, sample) where active;
drop index product_sku_active;
create unique index product_sku_active on product (company_id, sku, sample) where active;

create function sample_prices_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if tg_table_name = 'estimate_version' then
    if new.constants_version like 'sample-%'
       and not exists (select 1 from project p where p.company_id = new.company_id and p.id = new.project_id and p.sample) then
      raise exception 'sample_price_on_real_job: SAMPLE prices belong to sample jobs only.' using errcode = 'RT409';
    end if;
    return new;
  end if;
  if exists (select 1 from price_event e where e.company_id = new.company_id and e.id = new.price_event_id and e.sample)
     and not exists (select 1 from estimate_version v join project p on p.company_id = v.company_id and p.id = v.project_id
                      where v.company_id = new.company_id and v.id = new.version_id and p.sample) then
    raise exception 'sample_price_on_real_job: SAMPLE prices belong to sample jobs only.' using errcode = 'RT409';
  end if;
  return new;
end
$$;
create trigger a00_sample_prices_guard before insert on estimate_version for each row execute function sample_prices_guard();
create trigger a00_sample_prices_guard before insert on estimate_version_price_event for each row execute function sample_prices_guard();
