
-- 361 (Gates 3, leads): a cleared phone number or email address keeps its contact_point row with value '' and normalized '' (the table is never
-- deleted from, and both columns are not null). A blank point is no number and no address, so the two lookups of 058 must not treat it as one:
--   contact_point_opted_out: the match "same kind and same normalized value on any contact" would join every blank point of the company to any
--     opt-out on one of them; a blank point is opted out only by its customer (the first test), never by its blank value;
--   contact_point_may_contact: a blank point is never offered, and in a merged customer's group a member's blank points do not count as "says no".
-- Everything else is 058's text.
create or replace function contact_point_opted_out(p_point uuid) returns boolean
  language plpgsql stable set search_path = public, pg_temp
  as $$
declare
  me record;
begin
  select cp.company_id, cp.kind, cp.normalized, coalesce(c.merged_into, c.id) as survivor into me
    from contact_point cp join contact c on c.company_id = cp.company_id and c.id = cp.contact_id
   where cp.id = p_point and cp.company_id = app_company_id();
  if not found then
    return false;
  end if;
  -- by the customer: this contact and every contact merged with it
  if exists (
       select 1
         from contact g
         join project_contact pc on pc.company_id = g.company_id and pc.contact_id = g.id
         join encounter_outcome e on e.company_id = pc.company_id and e.project_id = pc.project_id and e.kind = 'opt_out'
        where g.company_id = me.company_id and (g.id = me.survivor or g.merged_into = me.survivor)) then
    return true;
  end if;
  -- by the number or address, on any contact of the company (never by a blank value)
  if me.normalized = '' then
    return false;
  end if;
  return exists (
       select 1
         from contact_point cp
         join project_contact pc on pc.company_id = cp.company_id and pc.contact_id = cp.contact_id
         join encounter_outcome e on e.company_id = pc.company_id and e.project_id = pc.project_id and e.kind = 'opt_out'
        where cp.company_id = me.company_id and cp.kind = me.kind and cp.normalized = me.normalized);
end
$$;

create or replace function contact_point_may_contact(p_point uuid, p_channel text, p_project uuid default null) returns boolean
  language plpgsql stable set search_path = public, pg_temp
  as $$
declare
  me record;
  merged boolean;
begin
  if p_channel not in ('text', 'email') then
    return false;
  end if;
  select cp.company_id, cp.kind, cp.normalized, cp.consent_text, cp.consent_email, coalesce(c.merged_into, c.id) as survivor into me
    from contact_point cp join contact c on c.company_id = cp.company_id and c.id = cp.contact_id
   where cp.id = p_point and cp.company_id = app_company_id();
  if not found then
    return false;
  end if;
  if me.normalized = '' then
    return false;
  end if;
  if p_channel = 'text' and not (me.kind = 'phone' and me.consent_text) then
    return false;
  end if;
  if p_channel = 'email' and not (me.kind = 'email' and me.consent_email) then
    return false;
  end if;
  if contact_point_opted_out(p_point) then
    return false;
  end if;
  if p_project is not null and exists (select 1 from encounter_outcome e where e.company_id = me.company_id and e.project_id = p_project and e.kind = 'opt_out') then
    return false;
  end if;
  if exists (
       select 1 from contact g
        where g.company_id = me.company_id and (g.id = me.survivor or g.merged_into = me.survivor)
          and (case p_channel when 'text' then g.stop_text_at else g.stop_email_at end) is not null) then
    return false;
  end if;
  select count(*) > 1 into merged from contact g where g.company_id = me.company_id and (g.id = me.survivor or g.merged_into = me.survivor);
  if merged and exists (
       select 1
         from contact g
         join contact_point q on q.company_id = g.company_id and q.contact_id = g.id and q.normalized <> '' and q.kind::text = (case p_channel when 'text' then 'phone' else 'email' end)
        where g.company_id = me.company_id and (g.id = me.survivor or g.merged_into = me.survivor)
        group by g.id
       having not bool_or(case p_channel when 'text' then q.consent_text else q.consent_email end)) then
    return false;
  end if;
  return true;
end
$$;
