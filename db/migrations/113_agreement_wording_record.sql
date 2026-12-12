-- 113: the wording record of a stored agreement paper (A33b1; docs/changes/2026-12-12-A33b.md).
--   * agreement_document.wording_record: the wording versions the paper was printed with, a JSON list of
--     {kind, docId, language, version, fingerprint} (the generated wording manifest's rows). It is written when the paper is stored and
--     never changes: the row is append-only (013's agreement_document_append_only refuses every update and delete), its RLS policies
--     and its audit trigger (013) cover the new column as they cover the others. Null for every row stored before this migration (not
--     backfilled: those papers were printed by the line renderer, and no wording version is known for them) and for a paper still printed
--     by the line renderer (the contract and the execution record, until A33b2 and A33b3).
--   * schema: a new value for the cancellation notice printed from the notice templates, 'rooftec.cancellation-notice/2'. 'rooftec.cancellation-notice/1'
--     stays allowed for the rows already stored, and a /1 row never carries a wording record (it was printed by the line renderer). A template-printed
--     notice (/2) always carries a wording record, a non-empty list.
--   The renderer check ('rooftec-textpdf/1') stays: textPdf still writes the bytes.
alter table agreement_document add column wording_record jsonb;
alter table agreement_document add constraint wording_record_shape check (wording_record is null or jsonb_typeof(wording_record) = 'array');
alter table agreement_document drop constraint kind_schema;
alter table agreement_document add constraint kind_schema check (
  (kind = 'contract' and schema = 'rooftec.contract/1')
  or (kind = 'notice' and schema in ('rooftec.cancellation-notice/1', 'rooftec.cancellation-notice/2'))
  or (kind = 'execution_record' and schema = 'rooftec.execution-record/1'));
alter table agreement_document add constraint notice_2_wording check (
  schema <> 'rooftec.cancellation-notice/2'
  or (case when jsonb_typeof(wording_record) = 'array' then jsonb_array_length(wording_record) > 0 else false end));
alter table agreement_document add constraint notice_1_no_wording check (
  schema <> 'rooftec.cancellation-notice/1' or wording_record is null);
-- The contract and the execution record are still printed by the line renderer (until A33b2 and A33b3): no wording record.
alter table agreement_document add constraint line_papers_no_wording check (
  kind = 'notice' or wording_record is null);
