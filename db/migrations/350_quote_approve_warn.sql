-- 350 (gates2 quotes): four quote rules become warnings the person acknowledges (Carson, 2026-12-16: "For legal things I want an acknowledge
-- button but nevers stops you. Only warns with acknowledge"; "Nothing for the owner should be blocked"; docs/spec/acknowledge.md).
--   * Approve a version whose total is unknown: allowed once the server has recorded the warning 'quote.approve_total_unknown' for the version
--     (warning_ack, migration 341) in the same transaction. The total stays null (unknown), never 0; the customer document prints "Total: not set".
--   * Approve a version that has a newer one: allowed with 'quote.approve_superseded' recorded the same way.
--   * More than 20 options in a project, more than 100 versions in an option: the warnings 'quote.option_limit' and 'quote.version_limit'
--     (the server asks); the database keeps a far higher ceiling (200 options, 1000 versions) so a runaway loop cannot fill the tables.
--     The agreement's version number follows the version's.
--   * A signed copy on a voided, returned or declined version (one that has its customer document): allowed with 'quote.signed_copy_closed_version'
--     recorded the same way. An accepted version still takes none, and a change order's file is its own.
-- Everything else in estimate_version_guard and quote_signed_copy_guard stays as the latest definition has it (251, then 310's delete way-through): the function text is
-- read from the database and only these three refusals change, so the check below fails loudly if either text is not found exactly once.

alter table estimate_version drop constraint approval_fields;
alter table estimate_version add constraint approval_fields check (
  (approved_by is null and approved_at is null and document_sha256 is null and approved_snapshot_sha256 is null)
  or (approved_by is not null and approved_at is not null and document_sha256 is not null and approved_snapshot_sha256 is not null
      and approved_snapshot_sha256 = snapshot_sha256));

alter table estimate_option drop constraint estimate_option_position_check;
alter table estimate_option add constraint estimate_option_position_check check (position between 1 and 200);
alter table estimate_version drop constraint estimate_version_number_check;
alter table estimate_version add constraint estimate_version_number_check check (number between 1 and 1000);
alter table agreement drop constraint agreement_version_number_check;
alter table agreement add constraint agreement_version_number_check check (version_number between 1 and 1000);

do $migration$
declare
  def text := pg_get_functiondef('estimate_version_guard()'::regprocedure);
  acked constant text := $q$exists (select 1 from warning_ack w where w.company_id = old.company_id and w.subject_table = 'estimate_version'
                       and w.subject_id = old.id::text and w.warning_key = '%s')$q$;
  from_a constant text := $q$    if exists (select 1 from estimate_version s where s.company_id = old.company_id and s.supersedes_id = old.id) then$q$;
  to_a constant text := format($q$    if exists (select 1 from estimate_version s where s.company_id = old.company_id and s.supersedes_id = old.id)
       and not (new.state = 'approved' and %s) then$q$, format(acked, 'quote.approve_superseded'));
  from_b constant text := $q$    if old.total_cents is null then$q$;
  to_b constant text := format($q$    if old.total_cents is null and not %s then$q$, format(acked, 'quote.approve_total_unknown'));
begin
  if (length(def) - length(replace(def, from_a, ''))) / length(from_a) <> 1 then
    raise exception '350: the superseded refusal is not in estimate_version_guard exactly once';
  end if;
  if (length(def) - length(replace(def, from_b, ''))) / length(from_b) <> 1 then
    raise exception '350: the unknown-total refusal is not in estimate_version_guard exactly once';
  end if;
  execute replace(replace(def, from_a, to_a), from_b, to_b);
end
$migration$;

do $migration$
declare
  def text := pg_get_functiondef('quote_signed_copy_guard()'::regprocedure);
  from_c constant text := $q$v.state not in ('approved', 'issued') then$q$;
  to_c constant text := $q$(v.state not in ('approved', 'issued') and not (v.state <> 'accepted' and exists (select 1 from warning_ack w
                         where w.company_id = v.company_id and w.subject_table = 'estimate_version' and w.subject_id = v.id::text
                           and w.warning_key = 'quote.signed_copy_closed_version'))) then$q$;
begin
  if (length(def) - length(replace(def, from_c, ''))) / length(from_c) <> 1 then
    raise exception '350: the closed-version refusal is not in quote_signed_copy_guard exactly once';
  end if;
  execute replace(def, from_c, to_c);
end
$migration$;
