-- 141: measurement method studio_model_total (studio intake follow-up, Carson 2026-12-10: "Label as Measured").
--
-- A confirmed Roof Layer Studio line is a measured value whose source is the studio file. Only the studio confirm
-- writes this method; the ordinary measurements route does not accept it. 142 uses the value (constraints and guard).
--
-- Nothing else goes in this file: server/migrate.ts runs each file in one transaction, and a new enum value cannot be
-- used before the transaction that adds it commits.
alter type measurement_method add value 'studio_model_total';
