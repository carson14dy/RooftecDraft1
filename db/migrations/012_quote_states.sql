-- 012: two more quote version states (T13, data-model open item 3).
--
-- issued: an approved version Carson confirmed as sent through a manual delivery (a quote, or an agreement bound to it).
-- declined: the customer's no, recorded by Owner/Admin with a reason. Sending is never acceptance.
--
-- Nothing else goes in this file: server/migrate.ts runs each file in one transaction, and a new enum value cannot be
-- used before the transaction that adds it commits. 014 uses both values (the transition table and the guard).
alter type quote_version_state add value 'issued' after 'approved';
alter type quote_version_state add value 'declined' after 'accepted';
