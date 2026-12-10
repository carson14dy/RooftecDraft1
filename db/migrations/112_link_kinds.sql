-- A38a (plan A38; 1.4d): the link kinds. A customer link may carry a change order, a completion certificate, a warranty, an invoice, a
-- receipt or a credit memo, and those papers may be delivered by SMS or email (a link) as well as in person. Before this, 019 (money) and
-- 033 (change order, certificate, warranty) allowed in person only.
--
-- What changes, and nothing else:
--   * delivery: credit_memo joins the money purposes (it names its payment document); the two in-person-only constraints are dropped.
--   * delivery_guard, delivery_recheck and both delivery_bound_files functions that list the money purposes: credit_memo is added to each
--     list; delivery_guard no longer refuses a link channel for a money or T15 paper; delivery_recheck does not call a credit memo
--     "already paid" (as for a receipt); a credit memo binds its own credit_memo document.
--   * signed_link_guard: a payer may be the audience of a money paper; a change-order or closeout link may name an agreement whose
--     own version is not the link's (the change version, the contract version); and a link to one of the six papers must be a
--     documents link carrying that one stored paper of its own agreement. The Owner/Admin-only rule for every link is unchanged.
-- Every function is rewritten from its latest stored definition (the 037 pattern), each edit counted, so a stale copy cannot come back.
-- The enum value is committed in 111_credit_memo_purpose.sql. No table or column is added, so the export and restore lists stand.

create function a38_sub(p_fn regprocedure, p_from text, p_to text, p_expected integer default 1) returns void
  language plpgsql
  as $$
declare
  def text := pg_get_functiondef(p_fn);
  n integer := (length(def) - length(replace(def, p_from, ''))) / length(p_from);
begin
  if n <> p_expected then
    raise exception 'a38_sub: % matches % place(s), expected %: %', p_fn, n, p_expected, p_from;
  end if;
  execute replace(def, p_from, p_to);
end
$$;

-- ---------- delivery: a credit memo names its payment document; a paper may go by link ----------
alter table delivery drop constraint delivery_money_document;
alter table delivery add constraint delivery_money_document check ((purpose in ('invoice', 'receipt', 'payment_reminder', 'credit_memo')) = (payment_document_id is not null));
alter table delivery drop constraint delivery_money_in_person;
alter table delivery drop constraint delivery_t15_in_person;

-- ---------- the files a delivery carries ----------
select a38_sub('delivery_bound_files(uuid, delivery_purpose, uuid, uuid)'::regprocedure,
  '''invoice'', ''receipt'', ''payment_reminder''', '''invoice'', ''receipt'', ''payment_reminder'', ''credit_memo''');
select a38_sub('delivery_bound_files(uuid, delivery_purpose, uuid, uuid, uuid)'::regprocedure,
  '''invoice'', ''receipt'', ''payment_reminder''', '''invoice'', ''receipt'', ''payment_reminder'', ''credit_memo''');
select a38_sub('delivery_bound_files(uuid, delivery_purpose, uuid, uuid, uuid)'::regprocedure,
  '(case when p_purpose = ''receipt'' then ''receipt'' else ''invoice'' end)', '(case p_purpose when ''receipt'' then ''receipt'' when ''credit_memo'' then ''credit_memo'' else ''invoice'' end)');

-- ---------- the pre-send check ----------
select a38_sub('delivery_recheck(delivery)'::regprocedure,
  '''invoice'', ''receipt'', ''payment_reminder''', '''invoice'', ''receipt'', ''payment_reminder'', ''credit_memo''', 3);
-- A credit memo lowers what is owed, so it is never "already paid" (a receipt is exempt the same way).
select a38_sub('delivery_recheck(delivery)'::regprocedure, 'if d.purpose <> ''receipt'' then', 'if d.purpose not in (''receipt'', ''credit_memo'') then');

-- ---------- the delivery guard ----------
select a38_sub('delivery_guard()'::regprocedure,
  E'    if new.purpose in (''invoice'', ''receipt'', ''payment_reminder'') and new.channel <> ''in_person'' then\n      raise exception ''a money document is handed over in person only'' using errcode = ''check_violation'';\n    end if;\n',
  E'    -- A38a: a money document may also go by link (an SMS or email handed to Carson''s phone or mailbox), as a quote does.\n');
select a38_sub('delivery_guard()'::regprocedure,
  E'    if new.purpose in (''change_order'', ''completion_certificate'', ''warranty'') and new.channel <> ''in_person'' then\n      raise exception ''a change order, a completion certificate and a warranty are handed over in person only'' using errcode = ''check_violation'';\n    end if;\n',
  E'    -- A38a: so may a change order, a completion certificate and a warranty.\n');
select a38_sub('delivery_guard()'::regprocedure,
  '''invoice'', ''receipt'', ''payment_reminder''', '''invoice'', ''receipt'', ''payment_reminder'', ''credit_memo''', 6);

-- ---------- the link guard ----------
select a38_sub('signed_link_guard()'::regprocedure,
  'and pc.project_id = new.project_id and pc.role in (''owner'', ''signer'')) then',
  'and pc.project_id = new.project_id and (pc.role in (''owner'', ''signer'')
                    or (pc.role = ''payer'' and (new.files @> ''[{"kind": "invoice"}]'' or new.files @> ''[{"kind": "receipt"}]'' or new.files @> ''[{"kind": "credit_memo"}]'')))) then');
select a38_sub('signed_link_guard()'::regprocedure,
  'if not found or a.version_id <> new.version_id then',
  'if not found or (a.version_id <> new.version_id and not (new.files @> ''[{"kind": "change_order"}]'' or new.files @> ''[{"kind": "completion_certificate"}]'' or new.files @> ''[{"kind": "warranty"}]'')) then');
select a38_sub('signed_link_guard()'::regprocedure,
  E'  new.created_by := app_user_id();',
  E'  -- A38a: a link to a change order, a certificate, a warranty, an invoice, a receipt or a credit memo is a documents link to that one\n  -- stored paper of its own agreement (a change order: the change version that amends the agreement''s own).\n  if new.files @> ''[{"kind": "change_order"}]'' or new.files @> ''[{"kind": "completion_certificate"}]'' or new.files @> ''[{"kind": "warranty"}]''\n     or new.files @> ''[{"kind": "invoice"}]'' or new.files @> ''[{"kind": "receipt"}]'' or new.files @> ''[{"kind": "credit_memo"}]'' then\n    if new.purpose <> ''documents'' or jsonb_array_length(new.files) <> 1 or new.agreement_id is null then\n      raise exception ''a paper link is a documents link to one stored paper of its agreement'' using errcode = ''check_violation'';\n    end if;\n    if not (\n      (new.files -> 0 ->> ''kind'' = ''change_order'' and exists (select 1 from estimate_document d join estimate_version cv on cv.company_id = d.company_id and cv.id = d.version_id\n                where d.company_id = new.company_id and d.version_id = new.version_id and d.kind = ''change_order'' and d.sha256 = new.files -> 0 ->> ''sha256''\n                  and cv.amends_id = a.version_id))\n      or (new.files -> 0 ->> ''kind'' in (''completion_certificate'', ''warranty'') and exists (select 1 from closeout_document cd\n                where cd.company_id = new.company_id and cd.agreement_id = new.agreement_id and cd.contract_version_id = new.version_id\n                  and cd.kind = new.files -> 0 ->> ''kind'' and cd.sha256 = new.files -> 0 ->> ''sha256''))\n      or (new.files -> 0 ->> ''kind'' in (''invoice'', ''receipt'', ''credit_memo'') and exists (select 1 from payment_document pd\n                where pd.company_id = new.company_id and pd.agreement_id = new.agreement_id and pd.kind::text = new.files -> 0 ->> ''kind''\n                  and pd.sha256 = new.files -> 0 ->> ''sha256''))\n    ) then\n      raise exception ''a paper link carries a stored paper of its own agreement'' using errcode = ''check_violation'';\n    end if;\n  end if;\n  new.created_by := app_user_id();');

drop function a38_sub(regprocedure, text, text, integer);

-- ---------- "not current" for a paper link ----------
-- Whether the one stored paper a link carries is still the current one. Read by the public link routes under the link's own company
-- (row-level security applies; no SECURITY DEFINER). A paper link answers 410 not_current when this is false. It reads the paper's own
-- rows only and gives no figure: a link never shows a live ledger figure (an invoice, receipt or request is never proof of settlement).
--   change_order: the change version is not approved, issued or accepted any more (voided, returned, declined), has a successor
--       (version_is_superseded: an accepted change keeps its own life), or its price-hold day passed while it was not accepted;
--   completion_certificate, warranty: a newer document replaced it, the contract version moved, or (a certificate) the completion
--       day it prints was corrected;
--   invoice: a credit memo corrects it, a change superseded its payment schedule, or its installment is settled (the hand-over's
--       already_paid rule); receipt: its payment was reversed;
--   credit_memo: never replaced;
--   every kind: the agreement is voided.
create function link_paper_current(p_link uuid) returns boolean
  language plpgsql stable set search_path = public, pg_temp
  as $$
declare
  l signed_link%rowtype;
  v estimate_version%rowtype;
  a agreement%rowtype;
  cd closeout_document%rowtype;
  pd payment_document%rowtype;
  v_kind text;
  v_sha text;
  v_tz text;
  v_found boolean;
begin
  select * into l from signed_link s where s.id = p_link;
  if not found or jsonb_array_length(l.files) <> 1 then
    return false;
  end if;
  v_kind := l.files -> 0 ->> 'kind';
  v_sha := l.files -> 0 ->> 'sha256';
  select * into a from agreement x where x.company_id = l.company_id and x.id = l.agreement_id;
  if not found or a.state = 'voided' then
    return false;
  end if;
  if v_kind = 'change_order' then
    select * into v from estimate_version x where x.company_id = l.company_id and x.id = l.version_id;
    v_found := found;
    select c.time_zone into v_tz from company c where c.id = l.company_id;
    return v_found and v.state in ('approved', 'issued', 'accepted') and not version_is_superseded(v.company_id, v.id)
       and (v.state = 'accepted' or v.valid_until is null or (now() at time zone v_tz)::date <= v.valid_until);
  elsif v_kind in ('completion_certificate', 'warranty') then
    select * into cd from closeout_document x where x.company_id = l.company_id and x.agreement_id = l.agreement_id and x.kind = v_kind and x.sha256 = v_sha;
    return found
       and not exists (select 1 from closeout_document n where n.company_id = cd.company_id and n.supersedes_id = cd.id)
       and agreement_contract_version(cd.company_id, cd.agreement_id) is not distinct from cd.contract_version_id
       and (v_kind = 'warranty' or certificate_current(cd.company_id, cd.project_id, cd.canonical_json));
  elsif v_kind in ('invoice', 'receipt', 'credit_memo') then
    select * into pd from payment_document x where x.company_id = l.company_id and x.agreement_id = l.agreement_id and x.kind::text = v_kind and x.sha256 = v_sha;
    if not found then
      return false;
    end if;
    if v_kind = 'invoice' then
      return not exists (select 1 from payment_document m where m.company_id = pd.company_id and m.corrects_document_id = pd.id and m.kind = 'credit_memo')
         and not exists (select 1 from payment_schedule s where s.company_id = pd.company_id and s.supersedes_id = pd.schedule_id)
         -- settled: the hand-over's already_paid rule (T14): payments net of reversals and refunds, plus credits, cover the installment.
         and not coalesce(installment_paid_cents(pd.company_id, pd.schedule_id, pd.installment_kind) + installment_credit_cents(pd.company_id, pd.schedule_id, pd.installment_kind)
                            >= (select i.amount_cents from installment i where i.company_id = pd.company_id and i.schedule_id = pd.schedule_id and i.kind = pd.installment_kind), false);
    elsif v_kind = 'receipt' then
      return not exists (select 1 from payment_event e where e.company_id = pd.company_id and e.relates_to_id = pd.payment_event_id and e.kind = 'reversal');
    end if;
    return true;
  end if;
  return true;
end
$$;
revoke all on function link_paper_current(uuid) from public;
grant execute on function link_paper_current(uuid) to rooftec_app;
