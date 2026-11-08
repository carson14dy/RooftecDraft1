-- T14 (P04): the money delivery purposes. A file of its own because a new enum value cannot be used in the
-- transaction that adds it (012): migrations 018 and 019 use these values.
alter type delivery_purpose add value 'invoice';
alter type delivery_purpose add value 'receipt';
alter type delivery_purpose add value 'payment_reminder';
