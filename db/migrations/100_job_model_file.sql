-- A28: the model file of a job (plan A28, question 27). The Owner or an Admin attaches one picture file (PNG, JPEG or WebP) that the
-- house card shows as an illustration; no area, quantity or price is read from it. The bytes are in the blob store under the company's
-- content-addressed key; the row keeps the key, the SHA-256, the size, the file name and the type.
-- One live row per job. A replacement ends the earlier row (ended_by, ended_at) in the same transaction and never deletes it.

create table job_model_file (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  blob_key text not null check (length(blob_key) between 1 and 300),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size integer not null check (byte_size > 0),
  file_name text not null check (length(file_name) between 1 and 200),
  media_type text not null check (media_type in ('image/png', 'image/jpeg', 'image/webp')),
  attached_by text not null references auth_user ("id"),
  attached_at timestamptz not null default now(),
  ended_by text references auth_user ("id"),
  ended_at timestamptz,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, project_id) references project (company_id, id),
  constraint ended_together check ((ended_at is null) = (ended_by is null))
);
create unique index job_model_file_live on job_model_file (company_id, project_id) where ended_at is null;
create index job_model_file_by_project on job_model_file (company_id, project_id, attached_at desc);

-- Only an active Owner or Admin of the company attaches a model file or ends one (permissions.md; the route checks the same: the database
-- is the second layer, as job_document_guard is for files, 028 and 102).
create function job_model_file_insert_guard() returns trigger
  language plpgsql
  set search_path = public, pg_temp
  as $$
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin attaches a model file' using errcode = 'insufficient_privilege';
  end if;
  if new.attached_by <> app_user_id() or new.ended_at is not null or new.ended_by is not null then
    raise exception 'a model file is attached by the person who attaches it, and is live when attached' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger job_model_file_only_owner_admin before insert on job_model_file for each row execute function job_model_file_insert_guard();

-- Only the ending may change, once, and only an active Owner or Admin ends it; nothing else about the row, ever.
create function job_model_file_guard() returns trigger
  language plpgsql
  set search_path = public, pg_temp
  as $$
begin
  if new.id <> old.id or new.company_id <> old.company_id or new.project_id <> old.project_id or new.blob_key <> old.blob_key
      or new.sha256 <> old.sha256 or new.byte_size <> old.byte_size or new.file_name <> old.file_name or new.media_type <> old.media_type
      or new.attached_by <> old.attached_by or new.attached_at <> old.attached_at or new.created_at <> old.created_at
      or old.ended_at is not null or new.ended_at is null then
    raise exception 'a model file only ends, once; it is never changed or deleted' using errcode = 'insufficient_privilege';
  end if;
  if not is_active_member(old.company_id, array['owner_admin']::member_role[]) or new.ended_by <> app_user_id() then
    raise exception 'only an active Owner/Admin ends a model file' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger job_model_file_only_ends before update on job_model_file for each row execute function job_model_file_guard();
create trigger job_model_file_no_delete before delete on job_model_file for each row execute function append_only();

alter table job_model_file enable row level security;
alter table job_model_file force row level security;
create policy tenant on job_model_file using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
create trigger job_model_file_revision before update on job_model_file for each row execute function bump_revision();
create trigger job_model_file_audit after insert or update or delete on job_model_file for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on job_model_file for each statement execute function refuse_link_writes();
-- No delete right, and an update only sets the ending.
grant select, insert on job_model_file to rooftec_app;
grant update (ended_by, ended_at) on job_model_file to rooftec_app;
