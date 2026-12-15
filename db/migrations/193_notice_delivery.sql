-- Owner-finish: the stored door-to-door notice of cancellation sent on its own (purpose cancellation_notice, 192). The Owner or an Admin sends it
-- on an executed agreement, as a documents link (an SMS or email handed to Carson's phone or mailbox) or in person, at $0. It carries the stored
-- `notice` file of its agreement and nothing else.
--
-- What changes, and nothing else (the 112 pattern: each function is rewritten from its stored definition, each edit counted):
--   * delivery_bound_files (4-argument form): a cancellation_notice binds the agreement's stored notice only; null when there is none.
--   * delivery_recheck: a cancellation_notice, like an executed copy, needs an executed agreement (it is not "already executed", and it is
--     not an agreement for signing); every other check, suppression included, runs as for every purpose.
--   * delivery_guard: a new branch for the purpose (executed agreement only, a manual delivery only); one file where an agreement has two;
--     the Owner/Admin-only rule for every purpose but a quote or an agreement is unchanged.
-- Nothing here touches a clock, a deadline row, a step or a version: a notice delivery moves none of them, and nothing reads it as "notice
-- given". No table or column is added, so the export and restore lists stand. The wording, stored bytes and templates of the notice are not read
-- or written here.

create function nn_sub(p_fn regprocedure, p_from text, p_to text, p_expected integer default 1) returns void
  language plpgsql
  as $$
declare
  def text := pg_get_functiondef(p_fn);
  n integer := (length(def) - length(replace(def, p_from, ''))) / length(p_from);
begin
  if n <> p_expected then
    raise exception 'nn_sub: % matches % place(s), expected %: %', p_fn, n, p_expected, p_from;
  end if;
  execute replace(def, p_from, p_to);
end
$$;

-- ---------- the files a delivery carries ----------
select nn_sub('delivery_bound_files(uuid, delivery_purpose, uuid, uuid)'::regprocedure,
  E'         when p_purpose = ''quote'' then',
  E'         when p_purpose = ''cancellation_notice'' then\n      (select jsonb_agg(jsonb_build_object(''kind'', d.kind, ''sha256'', d.sha256))\n         from agreement_document d where d.company_id = p_company and d.agreement_id = p_agreement and d.kind = ''notice'')\n         when p_purpose = ''quote'' then');

-- ---------- the pre-send check ----------
select nn_sub('delivery_recheck(delivery)'::regprocedure,
  'elsif d.purpose = ''executed_copy'' and a.state <> ''executed'' then',
  'elsif d.purpose in (''executed_copy'', ''cancellation_notice'') and a.state <> ''executed'' then');
select nn_sub('delivery_recheck(delivery)'::regprocedure,
  'elsif d.purpose <> ''executed_copy'' and a.state <> ''approved'' then',
  'elsif d.purpose not in (''executed_copy'', ''cancellation_notice'') and a.state <> ''approved'' then');

-- ---------- the delivery guard ----------
select nn_sub('delivery_guard()'::regprocedure,
  E'      elsif new.purpose in (''invoice'', ''receipt'', ''payment_reminder'', ''credit_memo'') then\n        if a.state <> ''executed'' then',
  E'      elsif new.purpose = ''cancellation_notice'' then\n        -- The stored notice alone, on an executed agreement, as a recorded (manual) handover: a simulated one is never made.\n        if a.state <> ''executed'' then\n          raise exception ''agreement_closed: the agreement is %; a notice of cancellation goes alone only on an executed agreement'', a.state using errcode = ''RT409'';\n        end if;\n        if new.capability_mode <> ''manual'' then\n          raise exception ''a notice of cancellation is a recorded handover; it is never simulated'' using errcode = ''insufficient_privilege'';\n        end if;\n      elsif new.purpose in (''invoice'', ''receipt'', ''payment_reminder'', ''credit_memo'') then\n        if a.state <> ''executed'' then');
select nn_sub('delivery_guard()'::regprocedure,
  '(case when new.purpose in (''quote'', ''invoice'',',
  '(case when new.purpose in (''quote'', ''cancellation_notice'', ''invoice'',');

drop function nn_sub(regprocedure, text, text, integer);
