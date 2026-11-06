-- 006: backup runs (T9's backup part, backup-restore.md). One nightly backup covers the whole installation, so
-- this is a system table, not a company table: the backup command (the migration owner) writes it, and the app
-- reads it to warn Owner/Admin when a backup failed, is overdue, or has no offsite copy yet (A11/S45:
-- failure notification).

create table backup_run (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  -- Photos synced before this moment are inside the dump (its snapshot).
  snapshot_at timestamptz,
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'ok', 'local_only', 'failed')),
  encrypted boolean not null default false,
  -- Offsite copies verified in this run (rclone remotes); empty when the run stayed on the server.
  remotes text[] not null default '{}',
  dump_file text,
  dump_sha256 text check (dump_sha256 is null or dump_sha256 ~ '^[0-9a-f]{64}$'),
  photos_in_backup integer not null default 0 check (photos_in_backup >= 0),
  photos_copied integer not null default 0 check (photos_copied >= 0),
  photos_marked_durable integer not null default 0 check (photos_marked_durable >= 0),
  -- The full account, for the server's journal and the operator: may name photo ids and remotes.
  detail text,
  -- What Owner/Admin may read (server/backups.ts publicReason): no photo ids, counts or remote names, because
  -- the runs cover every company on the server.
  reason text,
  offsite boolean generated always as (cardinality(remotes) > 0) stored,
  constraint finished_when_done check ((status = 'running') = (finished_at is null))
);
create index backup_run_started_idx on backup_run (started_at desc);

-- The app reads only what the Owner/Admin notice needs; detail, remotes, file names and counts stay unreadable.
grant select (id, started_at, finished_at, status, encrypted, offsite, reason) on backup_run to rooftec_app;
