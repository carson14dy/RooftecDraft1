-- T15 (P05): the delivery purposes of a change order, a completion certificate and a warranty. A file of its own because a new enum value cannot be used in the transaction that adds it (012, 015).
alter type delivery_purpose add value 'change_order';
alter type delivery_purpose add value 'completion_certificate';
alter type delivery_purpose add value 'warranty';
