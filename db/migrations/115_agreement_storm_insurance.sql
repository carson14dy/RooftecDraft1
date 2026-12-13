-- 115: the storm and insurance answers of a prepared agreement (A33c1; docs/briefs/a33c1-storm-insurance-answers.md).
--   * agreement.storm_answer and agreement.insurance_answer: 'yes' or 'no', and null for unknown (plan A33: an unknown answer is treated as
--     yes, so the storm notice prints; unknown is not stored as a third word, it is no answer). Both are set once, by the insert that
--     prepares the agreement (Owner/Admin), and are facts of that prepared agreement (invariant 2): a change is a void and a new prepare.
--   * No change to agreement_guard: its update check already refuses any change to a column that is not in its lifecycle list ("its
--     bindings never change"), so these two columns cannot change after insert; no UPDATE privilege is granted on them either. The row's
--     RLS policies and its audit trigger (013) cover the new columns as they cover the others.
--   * No agreement row is rewritten: every agreement stored before this migration reads null (unknown), as its papers were printed.
alter table agreement add column storm_answer text check (storm_answer in ('yes', 'no'));
alter table agreement add column insurance_answer text check (insurance_answer in ('yes', 'no'));
