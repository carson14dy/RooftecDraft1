-- 061: the company's phone and email (A49). They join A18b's append-only store (060), so the same trigger, audit and history apply.
alter table company_legal_value drop constraint company_legal_value_field_check;
alter table company_legal_value add constraint company_legal_value_field_check
  check (field in ('business_form', 'legal_name', 'signer_name', 'signer_title', 'company_phone', 'company_email'));
