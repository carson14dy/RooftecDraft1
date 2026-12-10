-- 077: the reason for a pitch correction or retraction (A30). A section's pitch is overwritten in place with its revision, and every
-- change is kept in the audit row's before and after, so the reason lives beside the pitch and the audit history carries each one.
-- The route stores it when one is sent with a pitch change or retraction; it is optional (the new Measure screen's sheet asks for it).
alter table roof_section
  add column pitch_reason text check (pitch_reason is null or length(trim(pitch_reason)) between 1 and 500);
