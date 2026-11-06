-- 005: photos (T8): capture first, upload later, exactly once (photo-contract.md, FX12), and crew assignments.
--
-- * The phone names each photo (a UUID made at capture) and fingerprints it (SHA-256), so a retry or a resumed
--   upload refers to the same photo and can never make a second one.
-- * A photo ends as one original and one evidence record, created in the transaction that marks it synced.
-- * Originals are content-addressed in the blob store, per company, and never overwritten.
-- * durable_at stays empty until a completed backup holds the photo (A10/A11, amended); the phone keeps its
--   copy until then. Backups arrive with T9's P02 part.
-- * Crew reach a job only through an assignment (permissions.md: assigned work, no unassigned jobs).

create type photo_stage as enum ('before_work', 'decking_repairs', 'underlayment_flashing', 'finished_cleanup');
create type photo_state as enum ('pending', 'synced');

-- ---------- crew assignments: Owner/Admin assigns; an assignment ends, it is never deleted ----------
create table crew_assignment (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  user_id text not null references auth_user ("id"),
  assigned_by text not null references auth_user ("id"),
  assigned_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by text references auth_user ("id"),
  unique (company_id, id),
  foreign key (company_id, project_id) references project (company_id, id),
  constraint ended_together check ((ended_at is null) = (ended_by is null))
);
create unique index crew_assignment_active on crew_assignment (company_id, project_id, user_id) where ended_at is null;
create index crew_assignment_user_idx on crew_assignment (company_id, user_id) where ended_at is null;

-- Only the ending may change, once.
create function crew_assignment_guard() returns trigger
  language plpgsql
  as $$
begin
  if new.id <> old.id or new.company_id <> old.company_id or new.project_id <> old.project_id or new.user_id <> old.user_id
      or new.assigned_by <> old.assigned_by or new.assigned_at <> old.assigned_at or old.ended_at is not null then
    raise exception 'an assignment only ends, once' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger crew_assignment_only_ends before update on crew_assignment for each row execute function crew_assignment_guard();
create trigger crew_assignment_no_delete before delete on crew_assignment for each row execute function append_only();

-- ---------- photos ----------
create table photo (
  id uuid primary key,                                        -- made on the phone at capture
  company_id uuid not null references company (id),
  project_id uuid not null,
  stage photo_stage not null,
  section_id uuid,
  captured_by text not null references auth_user ("id"),
  captured_at timestamptz not null,                           -- the phone's clock
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif')),
  size_bytes bigint not null check (size_bytes > 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  bytes_received bigint not null default 0,
  state photo_state not null default 'pending',
  blob_key text,
  evidence_id uuid,
  uploaded_by text references auth_user ("id"),               -- differs from captured_by in an Owner's recovery
  synced_at timestamptz,
  durable_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (evidence_id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, section_id) references roof_section (company_id, id),
  foreign key (company_id, evidence_id) references evidence (company_id, id),
  constraint received_bounded check (bytes_received between 0 and size_bytes),
  constraint synced_complete check (
    state <> 'synced' or (bytes_received = size_bytes and blob_key is not null and evidence_id is not null
                          and uploaded_by is not null and synced_at is not null)),
  constraint pending_has_no_original check (state <> 'pending' or (blob_key is null and evidence_id is null and synced_at is null)),
  constraint durable_after_sync check (durable_at is null or state = 'synced')
);
create index photo_project_idx on photo (company_id, project_id, stage);

-- The capture record never changes; a synced photo keeps its original and evidence; durable_at is set once.
create function photo_guard() returns trigger
  language plpgsql
  as $$
begin
  if new.id <> old.id or new.company_id <> old.company_id or new.project_id <> old.project_id or new.stage <> old.stage
      or new.section_id is distinct from old.section_id or new.captured_by <> old.captured_by
      or new.captured_at <> old.captured_at or new.mime <> old.mime or new.size_bytes <> old.size_bytes
      or new.sha256 <> old.sha256 or new.created_at <> old.created_at then
    raise exception 'a photo''s capture record never changes' using errcode = 'insufficient_privilege';
  end if;
  if old.state = 'synced' and (new.state <> 'synced' or new.blob_key is distinct from old.blob_key
      or new.evidence_id is distinct from old.evidence_id or new.bytes_received <> old.bytes_received
      or new.uploaded_by is distinct from old.uploaded_by or new.synced_at is distinct from old.synced_at) then
    raise exception 'a synced photo keeps its original and its evidence record' using errcode = 'insufficient_privilege';
  end if;
  if old.durable_at is not null and new.durable_at is distinct from old.durable_at then
    raise exception 'durable_at is set once' using errcode = 'insufficient_privilege';
  end if;
  new.updated_at := now();
  return new;
end
$$;
create trigger photo_guard before update on photo for each row execute function photo_guard();
create trigger photo_no_delete before delete on photo for each row execute function append_only();

-- Audit the creation and the moments of syncing and durability, not every chunk.
create trigger photo_audit_insert after insert on photo for each row execute function audit_row();
create trigger photo_audit_state after update of state, durable_at on photo for each row execute function audit_row();
create trigger crew_assignment_audit after insert or update on crew_assignment for each row execute function audit_row();

do $$
declare t text;
begin
  foreach t in array array['crew_assignment', 'photo'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (company_id = app_company_id()) with check (company_id = app_company_id())', t);
  end loop;
end
$$;

grant select, insert, update on crew_assignment, photo to rooftec_app;

-- Names of the caller's company members, for choosing Crew and labelling photos. auth_user stays closed to
-- rooftec_app; this returns only users with a membership in app_company_id().
create function company_member_names() returns table (user_id text, name text)
  language sql stable security definer set search_path = public
  as $$
    select u."id", u."name" from auth_user u
     where exists (select 1 from membership m where m.user_id = u."id" and m.company_id = app_company_id())
  $$;
revoke all on function company_member_names() from public;
grant execute on function company_member_names() to rooftec_app;
