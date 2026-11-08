-- 023: a company's property can name the shared index building it was started from (MX2).
--
-- Create-or-open from a dot (Carson, 2026-11-08: "allow the user to create or open the matching lead or project
-- without duplicates"): one property per index building per company, so a second tap, a retry or a second tab opens
-- the first property instead of making another. The link is the company's own choice, kept in the company's row; the
-- shared index row is never changed, and another company's property at the same building stays apart (row-level
-- security on property, unchanged).

alter table property add column building_id uuid references building_index (id);
create unique index property_building_idx on property (company_id, building_id) where building_id is not null;
