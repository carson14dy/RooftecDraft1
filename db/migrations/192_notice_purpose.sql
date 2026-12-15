-- Owner-finish: the stored notice of cancellation may be sent on its own (a delivery purpose of its own). An enum value must be committed
-- before it is used, so it has a file of its own; 193_notice_delivery.sql follows.
alter type delivery_purpose add value 'cancellation_notice';
