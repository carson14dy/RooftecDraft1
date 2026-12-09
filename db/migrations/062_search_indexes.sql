-- 062: indexes for the shell's search (A20b; plan A20b, W2).
--   * pg_trgm is a trusted extension shipped with PostgreSQL: it lets a middle-of-the-text query ("lind") use an index.
--   * Three trigram indexes: the lowered address line and the normalized address of a property, and the lowered name of a contact.
--   No new table, no new column: search reads property, contact, project_contact and project through row-level security.
create extension if not exists pg_trgm;
create index property_address_trgm on property using gin (lower(address_line) gin_trgm_ops);
create index property_normalized_address_trgm on property using gin (normalized_address gin_trgm_ops);
create index contact_name_trgm on contact using gin (lower(name) gin_trgm_ops);
