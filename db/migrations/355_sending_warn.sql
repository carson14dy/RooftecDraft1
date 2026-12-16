-- 355 (gates2 sending): four delivery rules become warnings the person acknowledges (Carson, 2026-12-16: "For legal things I want an acknowledge
-- button but nevers stops you. Only warns with acknowledge"; "Nothing for the owner should be blocked"; "Keep the exceptions"; docs/spec/acknowledge.md).
--   * Another version of the project is accepted: a delivery is queued, reviewed, handed off or sent when 'delivery.another_version_accepted' is on
--     record (warning_ack, migration 341) for the version. The route records it in the same transaction; the trigger reads the key and the version.
--   * A money document or a change order on an agreement that is not executed: allowed with 'delivery.money_document_not_executed' or
--     'delivery.change_order_not_executed' on record for the agreement AND FOR THE AGREEMENT'S STATE NOW (the press stores {"agreementState": ...}; a
--     press given while the agreement was approved never lets a send through once it is voided or cancelled: that state asks again). The pre-send
--     re-check then does not suppress it for that state, and a newer version that was acknowledged ('delivery.superseded_version', on the version)
--     is not suppressed as superseded either.
-- Everything else in delivery_guard and delivery_recheck stays as the latest definition has it (a certificate or warranty on an agreement that is not
-- executed, a draft version, an agreement not approved for signing, consent, opt-out and the rest): the text is read from the database and only these
-- places change, so the check fails loudly if any text is not found exactly once (or the stated number of times).

create function pg_temp.patched(p_def text, p_from text, p_to text, p_times int) returns text
  language plpgsql as $$
begin
  if (length(p_def) - length(replace(p_def, p_from, ''))) / length(p_from) <> p_times then
    raise exception '355: "%" is not in the function exactly % time(s)', left(p_from, 60), p_times;
  end if;
  return replace(p_def, p_from, p_to);
end
$$;

-- A press on the agreement is good for the state it was given for: warning_values ->> 'agreementState' is that state. A stale press (another state) never
-- satisfies the database. Like warning_acknowledged (migration 360) it reads this company's rows only, so it is not security definer.
create function agreement_state_acknowledged(p_agreement_id text, p_warning_key text, p_state text) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$
  select exists (
    select 1 from warning_ack a
     where a.company_id = app_company_id() and a.subject_table = 'agreement' and a.subject_id = p_agreement_id and a.warning_key = p_warning_key
       and a.warning_values ->> 'agreementState' = p_state);
$$;
revoke all on function agreement_state_acknowledged(text, text, text) from public;
grant execute on function agreement_state_acknowledged(text, text, text) to rooftec_app;

do $migration$
declare
  def text := pg_get_functiondef('delivery_guard()'::regprocedure);
begin
  def := pg_temp.patched(def,
    $q$if new.purpose <> 'executed_copy' and project_has_accepted_version(new.company_id, ver.project_id, ver.id) then$q$,
    $q$if new.purpose <> 'executed_copy' and project_has_accepted_version(new.company_id, ver.project_id, ver.id)
       and not warning_acknowledged('estimate_version', ver.id::text, 'delivery.another_version_accepted') then$q$, 1);
  def := pg_temp.patched(def,
    $q$if old.purpose <> 'executed_copy' and project_has_accepted_version(old.company_id, ver.project_id, old.version_id) then$q$,
    $q$if old.purpose <> 'executed_copy' and project_has_accepted_version(old.company_id, ver.project_id, old.version_id)
       and not warning_acknowledged('estimate_version', old.version_id::text, 'delivery.another_version_accepted') then$q$, 3);
  def := pg_temp.patched(def,
    $q$if a.state <> 'executed' then
          raise exception 'agreement_closed: the agreement is %; money documents$q$,
    $q$if a.state <> 'executed' and not agreement_state_acknowledged(a.id::text, 'delivery.money_document_not_executed', a.state::text) then
          raise exception 'agreement_closed: the agreement is %; money documents$q$, 1);
  def := pg_temp.patched(def,
    $q$if a.state <> 'executed' then
          raise exception 'agreement_closed: the agreement is %; a change order$q$,
    $q$if a.state <> 'executed' and not agreement_state_acknowledged(a.id::text, 'delivery.change_order_not_executed', a.state::text) then
          raise exception 'agreement_closed: the agreement is %; a change order$q$, 1);
  execute def;
end
$migration$;

do $migration$
declare
  def text := pg_get_functiondef('delivery_recheck(delivery)'::regprocedure);
begin
  def := pg_temp.patched(def, $q$  v_tz text;
begin$q$, $q$  v_tz text;
  v_ack boolean := false;
begin$q$, 1);
  def := pg_temp.patched(def,
    $q$    return 'superseded';$q$,
    $q$    if not warning_acknowledged('estimate_version', ver.id::text, 'delivery.superseded_version') then
      return 'superseded';
    end if;$q$, 1);
  def := pg_temp.patched(def,
    $q$    if a.state = 'voided' then$q$,
    $q$    v_ack := case when d.purpose in ('invoice', 'receipt', 'payment_reminder', 'credit_memo')
                  then agreement_state_acknowledged(a.id::text, 'delivery.money_document_not_executed', a.state::text)
                  when d.purpose = 'change_order' then agreement_state_acknowledged(a.id::text, 'delivery.change_order_not_executed', a.state::text)
                  else false end;
    if a.state = 'voided' and not v_ack then$q$, 1);
  def := pg_temp.patched(def, $q$    if a.state = 'cancelled' then$q$, $q$    if a.state = 'cancelled' and not v_ack then$q$, 1);
  def := pg_temp.patched(def, $q$      if a.state <> 'executed' then
        return 'approval_revoked';$q$, $q$      if a.state <> 'executed' and not v_ack then
        return 'approval_revoked';$q$, 1);
  def := pg_temp.patched(def,
    $q$if a.state <> 'executed' or (d.purpose = 'change_order' and ver.amends_id is null) then$q$,
    $q$if (a.state <> 'executed' and not v_ack) or (d.purpose = 'change_order' and ver.amends_id is null) then$q$, 1);
  execute def;
end
$migration$;
