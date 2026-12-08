-- 036: the company's changed words (A39a; plan 1.4h, rows W57, W58, W60; data-model.md "Language and words").
--
-- * word_change: one row for each change of a word, append-only. A row holds the word's key, the language, the new text, a
--   note, who changed it and when. The word a screen shows is the latest row for its key and language, else the word file's
--   (public/words/en.json and es.json); every earlier text stays and can be put back by a new row (restores_id names the row
--   it brings back). An update, a delete and a truncate are refused.
-- * Only an active Owner/Admin writes a row (permissions.md: "only Owner/Admin changes a word"); every member reads the
--   company's changed words, since every member reading that language sees them.
-- * Paperwork wording is a stored version with a fingerprint for each language, never a word: a key that begins "paper." is
--   refused here as well as in the route. The route also checks the key is a word of the files, that no value marker ({1})
--   is dropped and that the text is not a bare number; the database holds what it can alone: a non-empty single line of at
--   most 500 characters, a key in the key format, a language of en or es.
-- * set_my_language(): each member sets their own language (W57). The membership table is changed by an active Owner/Admin
--   only (membership_guard, migration 011), so the member's own language goes through this one function, which changes the
--   language of the signed-in person's own live membership and nothing else. It relies on the function owner bypassing
--   row-level security, as my_companies() does (migration 035; server/owner-reach.ts checks it at start).

create table word_change (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  key text not null check (key ~ '^[a-z0-9]+([.-][a-z0-9]+)*$' and length(key) <= 200 and key !~ '^paper[.]'),
  language text not null check (language in ('en', 'es')),
  text text not null check (text = btrim(text) and length(text) between 1 and 500 and text !~ '[[:cntrl:]]'),
  note text check (note is null or length(btrim(note)) between 1 and 500),
  restores_id uuid,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, restores_id) references word_change (company_id, id),
  constraint word_change_not_self check (restores_id is distinct from id)
);
create index word_change_key_idx on word_change (company_id, language, key, created_at desc, id);

create function word_change_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  prev word_change%rowtype;
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin changes a word' using errcode = 'insufficient_privilege';
  end if;
  if new.restores_id is not null then
    select * into prev from word_change x where x.company_id = new.company_id and x.id = new.restores_id;
    if not found or prev.key <> new.key or prev.language <> new.language then
      raise exception 'a restore brings back an earlier text of the same word' using errcode = 'check_violation';
    end if;
  end if;
  new.created_by := app_user_id();
  new.created_at := now();
  return new;
end
$$;
revoke all on function word_change_guard() from public;

alter table word_change enable row level security;
alter table word_change force row level security;
create policy tenant on word_change using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on word_change to rooftec_app;
create trigger word_change_guard before insert on word_change for each row execute function word_change_guard();
create trigger word_change_append_only before update or delete on word_change for each row execute function append_only();
create trigger word_change_no_truncate before truncate on word_change for each statement execute function append_only();
create trigger word_change_audit after insert on word_change for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on word_change for each statement execute function refuse_link_writes();

-- ---------- the person's own language ----------
create function set_my_language(p_language text) returns text
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  v_user text := (select app_user_id());
  v_company uuid := (select app_company_id());
begin
  if v_user is null or v_company is null then
    raise exception 'sign in first' using errcode = 'insufficient_privilege';
  end if;
  if p_language is null or p_language not in ('en', 'es') then
    raise exception 'a language is en or es' using errcode = 'check_violation';
  end if;
  update membership set language = p_language
   where company_id = v_company and user_id = v_user and revoked_at is null;
  if not found then
    raise exception 'no live membership in this company' using errcode = 'insufficient_privilege';
  end if;
  return p_language;
end
$$;
revoke all on function set_my_language(text) from public;
grant execute on function set_my_language(text) to rooftec_app;
