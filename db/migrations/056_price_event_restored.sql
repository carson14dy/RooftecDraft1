-- 056: a supplier price taken back to the default (A43 review round 1, plan 1.4c part 2).
--   "Restore the default" on a supplier price has no signed default to return to, so the price reads unknown (never $0, never the last value,
--   and not "unavailable"). The event kind is its own: the history keeps every earlier price, and a price entered afterwards (by entry order,
--   whatever day it was observed) brings one back. The existing checks already fit it: no price and no observed time.
alter type price_event_kind add value if not exists 'restored_default';
