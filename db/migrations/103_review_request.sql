-- 103: the review request (A37 engine; plan A37, design pgRevGo and pgResGo).
--   * A job's review request is a draft text a person sends from their own phone: the app sends nothing. It may be handed over before the job
--     is closed (the design does not gate it). One row per job records the one phone number chosen for it (contact_point_id: its consent is the
--     check), who was handed the draft (the follow-up person), who handed it and when, and what came of it. It is not a delivery (014): a delivery belongs to a document version.
--   * result is set once ('left_a_review', 'said_not_now', 'no_answer', or 'other' with the typed words) and never changed; a row is never deleted.
--   * It references only company, project, contact point and membership (migrations before 103).
create table review_request (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  project_id uuid not null,
  contact_point_id uuid not null,
  body text not null check (length(trim(body)) between 1 and 2000),
  handed_to_membership_id uuid not null,
  handed_by_membership_id uuid not null,
  handed_at timestamptz not null default now(),
  result text check (result in ('left_a_review', 'said_not_now', 'no_answer', 'other')),
  result_other text check (result_other is null or length(trim(result_other)) between 1 and 200),
  result_by_membership_id uuid,
  result_at timestamptz,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, project_id),
  foreign key (company_id, project_id) references project (company_id, id),
  foreign key (company_id, contact_point_id) references contact_point (company_id, id),
  foreign key (company_id, handed_to_membership_id) references membership (company_id, id),
  foreign key (company_id, handed_by_membership_id) references membership (company_id, id),
  foreign key (company_id, result_by_membership_id) references membership (company_id, id),
  check ((result is null) = (result_by_membership_id is null) and (result is null) = (result_at is null)),
  check ((result = 'other') = (result_other is not null))
);

-- The result is set once; nothing else on the row changes after the insert.
create function review_request_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if old.result is not null then
    raise exception 'review_request_result_set' using errcode = 'check_violation', message = 'The result of a review request is set once.';
  end if;
  if new.result is null
     or (new.id, new.company_id, new.project_id, new.contact_point_id, new.body, new.handed_to_membership_id, new.handed_by_membership_id, new.handed_at, new.created_at)
        is distinct from (old.id, old.company_id, old.project_id, old.contact_point_id, old.body, old.handed_to_membership_id, old.handed_by_membership_id, old.handed_at, old.created_at) then
    raise exception 'review_request_immutable' using errcode = 'check_violation', message = 'A review request keeps its draft; only its result is added.';
  end if;
  return new;
end
$$;
revoke all on function review_request_guard() from public;

alter table review_request enable row level security;
alter table review_request force row level security;
create policy tenant on review_request using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
create trigger review_request_guard before update on review_request for each row execute function review_request_guard();
create trigger review_request_revision before update on review_request for each row execute function bump_revision();
create trigger review_request_no_delete before delete on review_request for each row execute function append_only();
create trigger review_request_no_truncate before truncate on review_request for each statement execute function append_only();
create trigger review_request_audit after insert or update or delete on review_request for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on review_request for each statement execute function refuse_link_writes();
grant select, insert on review_request to rooftec_app;
grant update (result, result_other, result_by_membership_id, result_at) on review_request to rooftec_app;
