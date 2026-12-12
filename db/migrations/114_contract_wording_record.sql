-- 114: the contract printed from the agreement template carries its wording record (A33b2; docs/changes/2026-12-12-A33b.md).
--   * schema: a new value for the contract printed from the agreement template, 'rooftec.contract/2'. Its JSON is the typed contract
--     (so a reader of the contractor block reads either shape) plus the printed paper. 'rooftec.contract/1' stays allowed for the rows
--     already stored and never carries a wording record (it was printed by the line renderer). A template-printed contract (/2) always
--     carries a wording record, a non-empty list.
--   * line_papers_no_wording (113) said the contract and the execution record carry no record. It now says only the execution record and a
--     /1 contract carry none (the execution record is still printed by the line renderer until A33b3). A notice keeps 113's own checks.
--   agreement_document stays append-only (013): no existing row changes.
alter table agreement_document drop constraint kind_schema;
alter table agreement_document add constraint kind_schema check (
  (kind = 'contract' and schema in ('rooftec.contract/1', 'rooftec.contract/2'))
  or (kind = 'notice' and schema in ('rooftec.cancellation-notice/1', 'rooftec.cancellation-notice/2'))
  or (kind = 'execution_record' and schema = 'rooftec.execution-record/1'));
alter table agreement_document add constraint contract_2_wording check (
  schema <> 'rooftec.contract/2'
  or (case when jsonb_typeof(wording_record) = 'array' then jsonb_array_length(wording_record) > 0 else false end));
alter table agreement_document add constraint contract_1_no_wording check (
  schema <> 'rooftec.contract/1' or wording_record is null);
alter table agreement_document drop constraint line_papers_no_wording;
alter table agreement_document add constraint line_papers_no_wording check (
  kind <> 'execution_record' or wording_record is null);
