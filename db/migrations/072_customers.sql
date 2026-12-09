-- 072: customers (A45, plan 4.1). A customer is a contact: the plan and data model name a "customer id" but define none, so contact.id is the
-- customer's identity and no number is added. This migration adds only the merge pointer, so the merge and its undo (T2) need no second one.
--   * contact.merged_into: set when this contact is merged into a survivor; null for a live customer. Nothing is moved or deleted: the merged
--     contact, its contact points and its project_contact rows stay with their raw source IDs (data-model.md, "merge keeps raw source IDs").
--     Reads resolve a merged contact to its survivor; an undo clears the three columns.
--   * merged_by, merged_at: who and when. All three are set together or all three are null.
-- Do-not-contact has no column or table of its own: it is the per-channel consent on contact_point and the opt_out encounter outcome (CG5).
alter table contact
  add column merged_into uuid,
  add column merged_by text references auth_user ("id"),
  add column merged_at timestamptz,
  add constraint contact_merge_pointer_whole check ((merged_into is null) = (merged_by is null) and (merged_into is null) = (merged_at is null)),
  add constraint contact_not_merged_into_itself check (merged_into is null or merged_into <> id),
  add constraint contact_merged_into_same_company foreign key (company_id, merged_into) references contact (company_id, id);
create index contact_merged_into_idx on contact (company_id, merged_into) where merged_into is not null;
