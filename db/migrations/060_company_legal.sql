-- 060: the company's legal settings (A18b; plan 1.4j; Carson, 2026-11-18: "Company is LLC").
--   The business form, the legal name, the signer's name and the signer's title, each append-only with who and when. The latest row
--   for a field is the value; a null value clears it. `generated` marks a value the build made up (the legal name, until Carson
--   confirms it). Every customer document reads its party line and signature block from these (packages/domain/src/company-identity.ts).
--   Only an active Owner/Admin writes.
create table company_legal_value (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  field text not null check (field in ('business_form', 'legal_name', 'signer_name', 'signer_title')),
  value text check (value is null or (length(value) between 1 and 200 and length(trim(value)) > 0)),
  generated boolean not null default false,
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id)
);
create index company_legal_value_head on company_legal_value (company_id, field, seq desc);

create function company_legal_value_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin changes the company''s legal settings' using errcode = 'insufficient_privilege';
    end if;
  end if;
  new.created_by := coalesce(app_user_id(), new.created_by);
  new.created_at := now();
  return new;
end
$$;

alter table company_legal_value enable row level security;
alter table company_legal_value force row level security;
create policy tenant on company_legal_value using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on company_legal_value to rooftec_app;
create trigger company_legal_value_guard before insert on company_legal_value for each row execute function company_legal_value_guard();
create trigger company_legal_value_append_only before update or delete on company_legal_value for each row execute function append_only();
create trigger company_legal_value_no_truncate before truncate on company_legal_value for each statement execute function append_only();
create trigger company_legal_value_audit after insert on company_legal_value for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on company_legal_value for each statement execute function refuse_link_writes();
revoke all on function company_legal_value_guard() from public;
