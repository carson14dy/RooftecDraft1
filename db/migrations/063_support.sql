-- 063: Help's "Message support" and the company's support contact (A20c; plan A20c, question 18).
--   * support_message: one message from a member to the Owner. Append-only. Only the Owner reads it (server/support.ts); the message
--     text never leaves this table: NO audit_row trigger (audit_row copies the whole row into audit_event, which the Owner and Admins
--     read through GET /audit). The route writes one audit_event row of its own with who, when and the topic, and no text.
--   * company_support_value: the company's support email and phone, append-only with who and when, the same way company_legal_value
--     (060) keeps the legal values. A sibling table: widening 060's field check would make the legal reader (storedLegal) count a
--     support row as a legal one. The latest row for a field is the value; a null value clears it. Only an active Owner/Admin writes.
create table support_message (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  membership_id uuid not null,
  topic text not null check (topic in ('question', 'broken', 'idea')),
  text text not null check (length(text) between 1 and 2000 and length(trim(text)) > 0),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, membership_id) references membership (company_id, id)
);
create index support_message_by_company on support_message (company_id, seq desc);

create function support_message_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    -- The sender is the signed-in member, never another.
    if not exists (select 1 from membership m where m.id = new.membership_id and m.company_id = new.company_id and m.user_id = app_user_id() and m.revoked_at is null) then
      raise exception 'a support message names its own sender' using errcode = 'insufficient_privilege';
    end if;
  end if;
  new.created_at := now();
  return new;
end
$$;

create table company_support_value (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  company_id uuid not null references company (id),
  field text not null check (field in ('support_email', 'support_phone')),
  value text check (value is null or (length(value) between 1 and 200 and length(trim(value)) > 0)),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id)
);
create index company_support_value_head on company_support_value (company_id, field, seq desc);

create function company_support_value_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin changes the company''s support contact' using errcode = 'insufficient_privilege';
    end if;
  end if;
  new.created_by := coalesce(app_user_id(), new.created_by);
  new.created_at := now();
  return new;
end
$$;

do $$
declare t text;
begin
  foreach t in array array['support_message', 'company_support_value'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()))', t);
    execute format('grant select, insert on %I to rooftec_app', t);
    execute format('create trigger %I before insert on %I for each row execute function %I()', t || '_guard', t, t || '_guard');
    execute format('create trigger %I before update or delete on %I for each row execute function append_only()', t || '_append_only', t);
    execute format('create trigger %I before truncate on %I for each statement execute function append_only()', t || '_no_truncate', t);
    execute format('create trigger refuse_link_writes before insert or update or delete on %I for each statement execute function refuse_link_writes()', t);
  end loop;
end
$$;
-- The contact's history is audited (it holds no message); the message is not (see above).
create trigger company_support_value_audit after insert on company_support_value for each row execute function audit_row();
revoke all on function support_message_guard() from public;
revoke all on function company_support_value_guard() from public;
