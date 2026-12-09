-- 072: customers (A45, plan 4.1). A customer is a contact: the plan and data model name a "customer id" but define none, so contact.id is the
-- customer's identity and no number is added. This migration adds only the merge pointer, so the merge and its undo (T2) need no second one.
--   * contact.merged_into: set when this contact is merged into a survivor; null for a live customer. Nothing is moved or deleted: the merged
--     contact, its contact points and its project_contact rows stay with their raw source IDs (data-model.md, "merge keeps raw source IDs").
--     Reads resolve a merged contact to its survivor; an undo clears the three columns.
--   * merged_by, merged_at: who and when. All three are set together or all three are null.
--   * stop_call_at, stop_text_at, stop_email_at, with stop_*_by: a customer's "stop", one channel at a time (question 57: honoured the same day).
--     A stop is a record of its own: it never changes the consent on a contact point (consent is what the customer gave; a stop is what they
--     withdrew), so clearing a stop cannot fabricate consent. Each stop is whole (time and who together) or null. Do-not-contact is still no
--     store of its own beyond these columns: CG5 reads the stop, the per-channel consent on contact_point and the opt_out encounter outcome.
--     The contact's revision and audit triggers already cover the columns, so every stop and clear is revisioned and audited.
alter table contact
  add column merged_into uuid,
  add column merged_by text references auth_user ("id"),
  add column merged_at timestamptz,
  add column stop_call_at timestamptz,
  add column stop_call_by text references auth_user ("id"),
  add column stop_text_at timestamptz,
  add column stop_text_by text references auth_user ("id"),
  add column stop_email_at timestamptz,
  add column stop_email_by text references auth_user ("id"),
  add constraint contact_stop_call_whole check ((stop_call_at is null) = (stop_call_by is null)),
  add constraint contact_stop_text_whole check ((stop_text_at is null) = (stop_text_by is null)),
  add constraint contact_stop_email_whole check ((stop_email_at is null) = (stop_email_by is null)),
  add constraint contact_merge_pointer_whole check ((merged_into is null) = (merged_by is null) and (merged_into is null) = (merged_at is null)),
  add constraint contact_not_merged_into_itself check (merged_into is null or merged_into <> id),
  add constraint contact_merged_into_same_company foreign key (company_id, merged_into) references contact (company_id, id);
create index contact_merged_into_idx on contact (company_id, merged_into) where merged_into is not null;
