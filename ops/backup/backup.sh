#!/bin/sh
# Rooftec database backup, P01 part of T9 (docs/spec/backup-restore.md).
# A custom-format pg_dump of the Compose database, with its SHA-256 beside it.
# Encryption and the offsite copies (Cloudflare R2, then Backblaze B2) arrive in P02, once Carson creates the
# accounts and the encryption method is chosen (backup-restore.md, open items 2 and 3).
#
#   ops/backup/backup.sh [backup folder]          default: /opt/siouxfallsapp/backups
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out="${1:-/opt/siouxfallsapp/backups}"
mkdir -p "$out"
chmod 700 "$out"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
file="$out/rooftec-$stamp.dump"
cd "$here/../../deploy"
docker compose exec -T db pg_dump -U rooftec -d rooftec --format=custom --no-owner > "$file"
(cd "$out" && sha256sum "$(basename "$file")" > "$(basename "$file").sha256")
echo "$file"
