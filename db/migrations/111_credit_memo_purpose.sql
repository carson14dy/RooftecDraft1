-- A38a: a credit memo is a delivery purpose of its own (015 added the other money purposes). An enum value must be committed before
-- it is used, so it has a file of its own; 112_link_kinds.sql follows.
alter type delivery_purpose add value 'credit_memo';
