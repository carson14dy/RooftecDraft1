-- 153: the storm day a territory was made for (A42a-2, the storm walk list; docs/briefs/a42-canvass.md).
--
-- A territory made from a storm walk list names its storm day. The walk list leaves out a building that already lies inside a territory
-- with that storm day, so a list is never walked twice. Null for every territory made another way. No other change: the table's
-- guards, row-level security and grants are as migration 024 made them.
alter table territory add column storm_day date;
