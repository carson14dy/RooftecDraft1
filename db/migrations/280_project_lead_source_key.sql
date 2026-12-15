-- 280: a project's lead source is a key of the company's own list (owner 10; docs/briefs/owner10-lead-source-keys.md).
-- Carson, 2026-12-14: build with the recommended option; he may change it later. Follow-up to migration 191 (PR 254), open item
-- "Owner finish: lead sources" 2: an added source was stored as lead_source = 'other' plus a project_lead_source row.
--   * The built-ins become list entries: every company holds one company_lead_source row for each of the 13 built-in keys, with
--     the labels of LEAD_SOURCES (packages/domain/src/leads.ts). A row the Owner already stored (a renamed or retired built-in) is
--     kept as it is. created_by is null on a seeded built-in: the list the company started with, not a person's change. The seed
--     inserts are audited like any other insert.
--   * A new company is seeded by a trigger on company, as company_first_team (035): bootstrap, add_company and the tests' seeds
--     all insert a company row.
--   * project.lead_source becomes text, a foreign key to (company_id, key) of company_lead_source. The column is rewritten with
--     alter column ... type ... using, not updated, so no project trigger fires: updated_at, revision, area_id, rule_set_key and the
--     project's audit trail stay as they were (the A60a backfill, 181, did the same). A project that had a project_lead_source row
--     now holds that row's key; every other project keeps its value.
--   * Kept, unchanged: lead_source_other (an added-source project keeps the name it had at create), the project_lead_source rows
--     (history; the server no longer writes new ones), the purge function (191) and the lead_source enum type (the 191 guard reads
--     it to mark a built-in, and the domain test checks it against LEAD_SOURCES).
--   * Like 035 and 181, this needs the owner login (a superuser or BYPASSRLS role): the seed and the backfill read and write
--     company tables under forced row-level security.
--   * A built-in added to LEAD_SOURCES later needs its enum value, a seed row for every company and a line in
--     seed_company_lead_sources(), in one migration; without the row, a new lead with that key fails on the foreign key.

-- ---------- the built-in list, stored ----------
alter table company_lead_source alter column created_by drop not null;
alter table company_lead_source add constraint company_lead_source_added_by_person check (built_in or created_by is not null);

-- The labels are LEAD_SOURCES' (tests/integration/owner10-lead-source-keys.test.ts checks them against the domain list).
create function seed_company_lead_sources(p_company uuid) returns void
  language sql set search_path = public, pg_temp
  as $$
  insert into company_lead_source (company_id, key, label, built_in)
  select p_company, s.key, s.label, true
    from (values ('phone_call', 'Phone call', 1), ('website_form', 'Website form', 2), ('ad', 'Ad', 3), ('referral', 'Referral', 4),
                 ('word_of_mouth', 'Word of mouth', 5), ('yard_sign', 'Yard sign', 6), ('repeat_customer', 'Repeat customer', 7),
                 ('neighbor_of_rooftec_job', 'Neighbor of a Rooftec job', 8), ('city_permit_record', 'City permit record', 9),
                 ('canvass', 'Canvass', 10), ('booking', 'Booking', 11), ('storm_opportunity', 'Storm opportunity', 12), ('other', 'Other', 13))
         as s (key, label, n)
   where not exists (select 1 from company_lead_source c where c.company_id = p_company and c.key = s.key)
   order by s.n
  on conflict do nothing;
$$;
revoke all on function seed_company_lead_sources(uuid) from public;

select seed_company_lead_sources(id) from company order by created_at, id;

create function company_seed_lead_sources() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  perform seed_company_lead_sources(new.id);
  return null;
end
$$;
create trigger company_seed_lead_sources after insert on company for each row execute function company_seed_lead_sources();

-- ---------- project.lead_source: the key ----------
create function lead_source_key_backfill(p_company uuid, p_project uuid, p_value text) returns text
  language sql stable set search_path = public, pg_temp
  as $$
  select coalesce((select pls.source_key from project_lead_source pls where pls.company_id = p_company and pls.project_id = p_project), p_value)
$$;

alter table project drop constraint other_source_named;
alter table project alter column lead_source type text using lead_source_key_backfill(company_id, id, lead_source::text);
drop function lead_source_key_backfill(uuid, uuid, text);
alter table project add constraint other_source_named check (lead_source <> 'other' or length(trim(coalesce(lead_source_other, ''))) > 0);
alter table project add constraint project_lead_source_key_fk foreign key (company_id, lead_source) references company_lead_source (company_id, key);
