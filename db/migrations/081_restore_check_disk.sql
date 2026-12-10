-- 081 (A50a T1): what Settings, Data and backups shows besides the nightly run.
--  - backup_run.disk_total_bytes: the size of the backups folder's disk when the run finished, beside free_disk_bytes
--    (migration 034), so the app can say how full it is. Null on the runs recorded before this migration, and when df
--    cannot say; never 0 for unknown.
--  - restore_check: one row for each restore drill (ops/backup/restore-check.sh), written when the drill ends, pass or
--    fail. Like backup_run (migration 006) it is an installation-wide system table: no company_id, no row-level security,
--    written only by the drill (the migration owner). `detail` is a short fixed phrase with no photo ids, counts or
--    names, because the drill covers every company on the server.
--  - The app (rooftec_app) reads the two disk columns and restore_check's id, checked_at, result and detail, and no
--    more: the backup file's name stays unreadable, as dump_file does. The route is Owner/Admin only (backup.read).

alter table backup_run
  add column disk_total_bytes bigint check (disk_total_bytes is null or disk_total_bytes >= 0);

create table restore_check (
  id uuid primary key default gen_random_uuid(),
  checked_at timestamptz not null default now(),
  backup_file text,
  result text not null check (result in ('passed', 'failed')),
  detail text check (detail is null or length(detail) <= 500)
);
create index restore_check_checked_idx on restore_check (checked_at desc);

grant select (free_disk_bytes, disk_total_bytes) on backup_run to rooftec_app;
grant select (id, checked_at, result, detail) on restore_check to rooftec_app;
