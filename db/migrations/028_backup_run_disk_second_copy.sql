-- 028 (A53): two more facts on each nightly backup run (plan 3.5; docs/spec/backup-restore.md).
--  - free_disk_bytes: the free space on the backups folder's disk when the run finished. Settings, Data and backups
--    reads it later; nothing in the app reads it yet.
--  - second_copy: the result of the copy to the storage account outside AWS (Carson, 2026-11-17):
--    ok = copied and verified there; failed = a copy or its check failed (the run fails too, so the Owner/Admin
--    notice is raised); not_configured = no second remote is set; skipped = nothing went offsite at all (no key).
--    Null on the runs recorded before this migration.
-- backup_run is an installation-wide system table (migration 006), not a company table: no company_id, no row-level
-- security, written only by the backup command (the migration owner). The app's column-level grant is unchanged, so
-- rooftec_app still cannot read either column.

alter table backup_run
  add column free_disk_bytes bigint check (free_disk_bytes is null or free_disk_bytes >= 0),
  add column second_copy text check (second_copy is null or second_copy in ('ok', 'failed', 'not_configured', 'skipped'));
