-- 154: the phone's own time of a queued door result (A42c, docs/briefs/a42c-canvass-phone.md).
--
-- A door result recorded with no signal is sent later. observed_at is the phone's clock at the door, kept only when the route finds it between
-- 7 days ago and 5 minutes ahead of the server's clock; otherwise it stays null and the event is still accepted. The server's "at" stays the
-- arrival time and the order of record. The table stays append-only: its triggers, policy and grants (024, 152) are untouched.
alter table canvass_event add column observed_at timestamptz;
