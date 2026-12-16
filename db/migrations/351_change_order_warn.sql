-- 351 (gates2 change orders): three change-order rules become warnings the Owner acknowledges (Carson, 2026-12-16: "For legal things I want an
-- acknowledge button but nevers stops you. Only warns with acknowledge"; "Nothing for the owner should be blocked"; docs/spec/acknowledge.md).
--   * Accept a change order with no returned signed copy on file: allowed once the server has recorded the warning
--     'change_order.accept_without_signed_copy' for the version (warning_ack, migration 341) in the same transaction AND the acceptance evidence
--     says so itself (detail.method = 'acknowledged_no_signed_copy', no returnFileId). The evidence is still manual, still bound to the
--     document hash. An acceptance whose evidence names a returned file keeps the old check exactly.
--   * Accept a change order on a closed job: allowed with 'change_order.accept_job_closed' recorded the same way.
--   * A returned signed file on a change order that is not approved or issued (a draft, returned, voided or declined one): allowed with
--     'change_order.returned_file_on_draft' recorded the same way. An accepted version still takes none, and a plain quote has no returned file.
--     A draft has no customer document yet, so the file's document hash may then be empty (it names no document, so it can never be the signed
--     copy a later acceptance needs).
-- The rest of each function is read from the database and only these three refusals change, so the checks below fail loudly if a text is not
-- found exactly once. Accepted versions are never overwritten, and the evidence checks (hash, kind, subject) stay.

alter table change_order_return_file alter column document_sha256 drop not null;

do $migration$
declare
  def text := pg_get_functiondef('estimate_version_change_accept_guard()'::regprocedure);
  from_a constant text := $q$or not exists (select 1 from change_order_return_file f$q$;
  to_a constant text := $q$or not (coalesce(ev.detail ->> 'method', '') = 'acknowledged_no_signed_copy' and (ev.detail ->> 'returnFileId') is null
          and exists (select 1 from warning_ack w where w.company_id = old.company_id and w.subject_table = 'estimate_version'
                       and w.subject_id = old.id::text and w.warning_key = 'change_order.accept_without_signed_copy'))
        and not exists (select 1 from change_order_return_file f$q$;
begin
  if (length(def) - length(replace(def, from_a, ''))) / length(from_a) <> 1 then
    raise exception '351: the signed-file refusal is not in estimate_version_change_accept_guard exactly once';
  end if;
  execute replace(def, from_a, to_a);
end
$migration$;

do $migration$
declare
  def text := pg_get_functiondef('estimate_version_change_closed_guard()'::regprocedure);
  from_b constant text := $q$c.kind = 'closed') then$q$;
  to_b constant text := $q$c.kind = 'closed')
     and not exists (select 1 from warning_ack w where w.company_id = new.company_id and w.subject_table = 'estimate_version'
                      and w.subject_id = new.id::text and w.warning_key = 'change_order.accept_job_closed') then$q$;
begin
  if (length(def) - length(replace(def, from_b, ''))) / length(from_b) <> 1 then
    raise exception '351: the closed-job refusal is not in estimate_version_change_closed_guard exactly once';
  end if;
  execute replace(def, from_b, to_b);
end
$migration$;

do $migration$
declare
  def text := pg_get_functiondef('change_order_return_file_guard()'::regprocedure);
  from_c constant text := $q$if v.amends_id is null or v.state not in ('approved', 'issued') then$q$;
  to_c constant text := $q$if v.amends_id is null or (v.state not in ('approved', 'issued') and not (v.state <> 'accepted' and exists (select 1 from warning_ack w
        where w.company_id = v.company_id and w.subject_table = 'estimate_version' and w.subject_id = v.id::text
          and w.warning_key = 'change_order.returned_file_on_draft'))) then$q$;
begin
  if (length(def) - length(replace(def, from_c, ''))) / length(from_c) <> 1 then
    raise exception '351: the closed-version refusal is not in change_order_return_file_guard exactly once';
  end if;
  execute replace(def, from_c, to_c);
end
$migration$;
