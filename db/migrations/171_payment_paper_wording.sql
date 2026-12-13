-- 171: the wording record and printed text of a stored payment paper (A34b T2; docs/briefs/a34b-payment-papers.md).
--   * payment_document.wording_record: the wording version the paper was printed with, a one-item JSON list of
--     {kind, docId, language ('en' or 'es'), version, fingerprint} (113's shape). payment_document.printed_text: the words the
--     customer sees, kept as text beside the PDF bytes. The server writes both at insert (T3).
--   * Both null or both set. Null on every row stored before this migration (not backfilled: those papers were printed by the line
--     renderer) and on rows written straight in SQL; there is no "required on new rows" trigger.
--   * printed_text meets the same backstop as document_json (018): no cost or margin key, no constant ID, never the word "simulated".
--   * Append-only: 018's payment_document_append_only refuses every update and delete, so neither column changes after insert.
--   * The audit trigger leaves printed_text out as it leaves out pdf and document_json; wording_record is audited.
alter table payment_document add column wording_record jsonb;
alter table payment_document add column printed_text text;
alter table payment_document add constraint wording_both_or_neither check ((wording_record is null) = (printed_text is null));
alter table payment_document add constraint wording_record_shape check (
  wording_record is null
  or (jsonb_typeof(wording_record) = 'array' and jsonb_array_length(wording_record) = 1
      and jsonb_typeof(wording_record -> 0) = 'object'
      and jsonb_typeof(wording_record -> 0 -> 'kind') = 'string'
      and jsonb_typeof(wording_record -> 0 -> 'docId') = 'string'
      and wording_record -> 0 ->> 'language' in ('en', 'es')
      and jsonb_typeof(wording_record -> 0 -> 'version') = 'number'
      and jsonb_typeof(wording_record -> 0 -> 'fingerprint') = 'string'
      and length(wording_record -> 0 ->> 'fingerprint') > 0));
alter table payment_document add constraint printed_text_internal check (
  printed_text is null
  or not (printed_text ~ ('"(labor|unitPrice|extended|materials|directCost|overhead|margin|floor|impliedMargin|impliedMarginNetOfExcise'
                          '|excise|overheadOverride|overheadPct|marginPct|laborOverrides|steepAddOns|floorCheck|priceEventIds'
                          '|reference|capabilityMode|capability_mode|mode)"[[:space:]]*:')
          or printed_text ~* 'simulated'
          or printed_text ~ '(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-[0-9]'));
drop trigger payment_document_audit on payment_document;
create trigger payment_document_audit after insert on payment_document for each row execute function audit_row_except('pdf', 'document_json', 'printed_text');
