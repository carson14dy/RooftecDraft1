-- 356 (gates2 quotes follow-up): accepting a quote version whose valid-until is unknown (CLK-10, price-hold days unset) warns, and the person
-- acknowledges (Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"; "Nothing for
-- the owner should be blocked"; docs/spec/acknowledge.md).
--   * estimate_version_guard no longer raises validity_unknown when the warning 'quote.accept_validity_unknown' is on record for the version
--     (warning_ack, migration 341; the route records it in the same transaction, before the write). The accepted version keeps valid_until null:
--     unknown is never zero or a made-up day, and every document prints "not set". An expired price still stops acceptance (a known date has passed).
--   * accepted_fields no longer requires valid_until on an accepted version. valid_until_needs_hold still holds (a date needs hold days).
-- The function text is read from the database and only the one refusal changes, so the check below fails loudly if it is not found exactly once.
-- A later migration that redefines estimate_version_guard must start from the live definition, or it drops this exception.

alter table estimate_version drop constraint accepted_fields;
alter table estimate_version add constraint accepted_fields check (
  (state = 'accepted') = (accepted_by is not null and accepted_at is not null and accepted_evidence_id is not null and acceptance_key is not null)
  and (state = 'accepted' or (accepted_by is null and accepted_at is null and accepted_evidence_id is null and acceptance_key is null)));

do $migration$
declare
  def text := pg_get_functiondef('estimate_version_guard()'::regprocedure);
  from_a constant text := $q$    if old.valid_until is null then$q$;
  to_a constant text := $q$    if old.valid_until is null and not exists (select 1 from warning_ack w where w.company_id = old.company_id
                       and w.subject_table = 'estimate_version' and w.subject_id = old.id::text and w.warning_key = 'quote.accept_validity_unknown') then$q$;
begin
  if (length(def) - length(replace(def, from_a, ''))) / length(from_a) <> 1 then
    raise exception '356: the validity_unknown refusal is not in estimate_version_guard exactly once';
  end if;
  execute replace(def, from_a, to_a);
end
$migration$;
