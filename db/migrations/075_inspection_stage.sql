-- 075: the "inspection" photo stage (A30). A pre-work inspection photo is not one of the four required closeout stages
-- (before work, decking and repairs, underlayment and flashing, finished roof and cleanup).
--
-- This file holds the enum value and nothing else: a new enum value cannot be used in the transaction that adds it, and
-- server/migrate.ts runs each file in one transaction. 076 uses the value (completion_record_guard skips it).
alter type photo_stage add value if not exists 'inspection';
