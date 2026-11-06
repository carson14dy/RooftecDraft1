#!/bin/sh
# Restores a backup into an isolated database beside the live one and reconciles it (T9, FX13):
# the same tables, row counts and content hashes; the same validated foreign keys; row-level security in place;
# and each company sees exactly its own rows afterward. The live database is only read.
#
#   ops/backup/restore-check.sh /opt/siouxfallsapp/backups/rooftec-YYYYMMDDTHHMMSSZ.dump
#
# The restored database is left for inspection; drop it when done (the script prints the command).
set -eu
dump=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
here=$(cd "$(dirname "$0")" && pwd)
(cd "$(dirname "$dump")" && sha256sum -c "$(basename "$dump").sha256")
target="rooftec_restore_$(date -u +%Y%m%d%H%M%S)"
cd "$here/../../deploy"
docker compose exec -T db psql -U rooftec -d postgres -v ON_ERROR_STOP=1 -c "create database $target"
docker compose exec -T db pg_restore -U rooftec -d "$target" --no-owner --exit-on-error < "$dump"
docker compose exec -T app node server/cli.js reconcile "$target"
echo "To drop the restored copy: docker compose exec -T db psql -U rooftec -d postgres -c 'drop database $target'"
