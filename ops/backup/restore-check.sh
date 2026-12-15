#!/bin/sh
# Restores a backup into an isolated database and checks it: the restore drill (T9, FX13, backup-restore.md).
#
#   ops/backup/restore-check.sh /var/lib/rooftec/backups/db/rooftec-YYYYMMDDTHHMMSSZ.sha256
#   (or any file of that backup: its .dump, .dump.age, .facts.json or .facts.json.age)
#
#   1. Checks the backup's files against their SHA-256 list.
#   2. Decrypts them with AGE_IDENTITY, the backup key from Carson's offline copy, when they are encrypted.
#   3. Restores into a new database, rooftec_restore_<time>. The live database is only read.
#   4. Reconciles the restore with the facts saved from the backup's own snapshot: counts, content hashes,
#      relationships, row-level security and tenant access afterward.
#   5. Decrypts the mirror (PHOTO_MIRROR, default the photos folder beside db/) into RESTORE_WORK and checks every
#      synced photo of the restore, and (owner 8) every other stored original (job files and crew papers, model
#      files, Roof Layer Studio files), against its original's SHA-256.
# It ends with RECONCILED, PHOTOS VERIFIED and FILES VERIFIED, or lists the problems and exits with an error. The restored
# database stays for inspection (the script names it). Decrypted files are removed at the end, unless the
# operator named their folder with RESTORE_WORK.
#
# Works on the server, or on a laptop with a downloaded offsite copy (ops/backup/README.md, "Restore drill").
# Settings:
#   AGE_IDENTITY          the backup key file (needed for encrypted backups)
#   PHOTO_MIRROR          the encrypted photo mirror            default <backup>/../photos
#   RESTORE_WORK          scratch folder for decrypted files    default a new temporary folder
#   ROOFTEC_CLI           the app's CLI                         default docker compose … exec -T app node server/cli.js
#   ROOFTEC_PSQL          psql without a database (-d is added) default docker compose … exec -T db psql -U rooftec
#   ROOFTEC_PG_RESTORE    pg_restore without a database         default docker compose … exec -T db pg_restore -U rooftec
#   RESTORE_ADMIN_DB      a database to connect to for "create database"   default postgres
#   RESTORE_RECORD_DB     the live database that keeps the drill's record (restore_check)   default rooftec
#   RESTORE_TARGET_PREFIX prefix for the restored database's name, e.g. a postgres:// URL ending in /   default none
set -eu

here=$(cd "$(dirname "$0")" && pwd)
compose="docker compose -f ${COMPOSE_FILE:-$here/../../deploy/docker-compose.yml}"
ROOFTEC_CLI="${ROOFTEC_CLI:-$compose exec -T app node server/cli.js}"
ROOFTEC_PSQL="${ROOFTEC_PSQL:-$compose exec -T db psql -U rooftec -v ON_ERROR_STOP=1}"
ROOFTEC_PG_RESTORE="${ROOFTEC_PG_RESTORE:-$compose exec -T db pg_restore -U rooftec --no-owner --exit-on-error}"
RESTORE_ADMIN_DB="${RESTORE_ADMIN_DB:-postgres}"
RESTORE_TARGET_PREFIX="${RESTORE_TARGET_PREFIX:-}"

cli() { eval "$ROOFTEC_CLI" '"$@"'; }
psql_to() { eval "$ROOFTEC_PSQL" '"$@"'; }
restore_to() { eval "$ROOFTEC_PG_RESTORE" '"$@"'; }

if [ $# -ne 1 ]; then
  echo "usage: ops/backup/restore-check.sh <backup file: rooftec-STAMP.sha256, .dump or .dump.age>" >&2
  exit 2
fi
dir=$(cd "$(dirname "$1")" && pwd)
name=$(basename "$1")
base=${name%%.*}
PHOTO_MIRROR="${PHOTO_MIRROR:-$dir/../photos}"
umask 077
# Decrypted customer data: a folder this script made is removed when it ends, whatever the result. A folder the
# operator named (RESTORE_WORK) is kept for inspection.
if [ -n "${RESTORE_WORK:-}" ]; then
  work="$RESTORE_WORK"
  own_work=""
  mkdir -p "$work"
else
  work=$(mktemp -d)
  own_work=1
fi
target=""
note=""
# One restore_check row for each drill, pass or fail (migration 081), through the same psql. A drill on a laptop has
# no live database to write to: that only prints a line and never changes the drill's result.
record() {
  if [ "$1" -eq 0 ]; then result=passed; else result=failed; fi
  psql_to -d "${RESTORE_RECORD_DB:-rooftec}" -v "file=$name" -v "result=$result" -v "note=${note:-stopped before the drill finished}" >/dev/null <<'SQL' || echo "Could not record the drill in the database (restore_check)."
insert into restore_check (backup_file, result, detail) values (:'file', :'result', :'note');
SQL
}
cleanup() {
  code=$?
  if [ "$code" -eq 0 ] && [ -z "$note" ]; then note="restored, reconciled with the backup's snapshot, photos and stored files verified"; fi
  # The decrypted customer data goes first; the record is written after, so nothing that can stall or fail leaves it behind.
  if [ -n "$own_work" ]; then
    rm -rf "$work"
    echo "Removed the decrypted files ($work)."
  else
    echo "Decrypted files kept in $work: delete them when done."
  fi
  record "$code"
  if [ -n "$target" ]; then echo "Restored database: $target. Drop it when done."; fi
  exit "$code"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
echo "Working folder for decrypted files: $work"

echo "== 1. checking $base against its SHA-256 list"
(cd "$dir" && sha256sum -c "$base.sha256")

echo "== 2. decrypting"
if [ -f "$dir/$base.dump.age" ]; then
  if [ -z "${AGE_IDENTITY:-}" ]; then echo "This backup is encrypted: set AGE_IDENTITY to the backup key file." >&2; exit 2; fi
  age -d -i "$AGE_IDENTITY" -o "$work/$base.dump" "$dir/$base.dump.age"
  age -d -i "$AGE_IDENTITY" -o "$work/facts.json" "$dir/$base.facts.json.age"
else
  cp "$dir/$base.dump" "$work/$base.dump"
  cp "$dir/$base.facts.json" "$work/facts.json"
fi

target="rooftec_restore_$(date -u +%Y%m%d%H%M%S)"
ref="$RESTORE_TARGET_PREFIX$target"
echo "== 3. restoring into $target"
psql_to -d "$RESTORE_ADMIN_DB" -c "create database $target" >/dev/null
restore_to -d "$ref" < "$work/$base.dump"

echo "== 4. reconciling with the backup's snapshot"
reconciled=0
cli reconcile-facts - "$ref" < "$work/facts.json" || reconciled=$?

echo "== 5. photos and stored files"
mkdir -p "$work/blobs"
psql_to -d "$ref" -At -F ' ' -c "select id, blob_key, sha256 from photo where state = 'synced' order by id" > "$work/photos.txt"
# Every other original the app stores (owner 8). The same tables as STORED_FILE_TABLES in server/backups.ts, which a unit test keeps in
# step. A dump from before a table's migration does not have it: such a table holds no files, and the drill goes on.
files_sql=""
for t in job_document job_model_file studio_import; do
  if [ "$(psql_to -d "$ref" -At -c "select to_regclass('$t') is not null")" = "t" ]; then
    files_sql="${files_sql:+$files_sql union all }select '$t' as kind, id, blob_key, sha256 from $t"
  fi
done
if [ -n "$files_sql" ]; then
  psql_to -d "$ref" -At -F ' ' -c "$files_sql order by kind, id" > "$work/files.txt"
else
  : > "$work/files.txt"
fi
# Checks one original from the mirror: $1 what it is, $2 its id, $3 its key, $4 its SHA-256. Counts into `bad`.
check_one() {
  src="$PHOTO_MIRROR/$3.age"
  out="$work/blobs/$3"
  if [ ! -f "$src" ]; then echo "MISSING: $1 $2 has no original in the backup"; bad=$((bad + 1)); return 0; fi
  mkdir -p "$(dirname "$out")"
  if ! age -d -i "${AGE_IDENTITY:-/dev/null}" -o "$out" "$src" 2>/dev/null; then echo "UNREADABLE: $1 $2's original does not decrypt"; bad=$((bad + 1)); return 0; fi
  if [ "$(sha256sum < "$out" | cut -d ' ' -f 1)" != "$4" ]; then echo "MISMATCH: $1 $2's original does not match its SHA-256"; bad=$((bad + 1)); fi
  return 0
}
checked=0
bad=0
while read -r id key sha; do
  checked=$((checked + 1))
  check_one photo "$id" "$key" "$sha"
done < "$work/photos.txt"
photos_bad=$bad
if [ "$photos_bad" -eq 0 ]; then echo "PHOTOS VERIFIED: $checked originals match their SHA-256."; else echo "PHOTOS NOT VERIFIED: $photos_bad of $checked"; fi
files=0
while read -r kind id key sha; do
  files=$((files + 1))
  case "$kind" in
    job_document) what="job file" ;;
    job_model_file) what="model file" ;;
    studio_import) what="studio file" ;;
    *) what="stored file" ;;
  esac
  check_one "$what" "$id" "$key" "$sha"
done < "$work/files.txt"
files_bad=$((bad - photos_bad))
if [ "$files_bad" -eq 0 ]; then echo "FILES VERIFIED: $files stored files match their SHA-256."; else echo "FILES NOT VERIFIED: $files_bad of $files"; fi

if [ "$reconciled" -ne 0 ]; then note="the restore did not reconcile with the backup's snapshot"; fi
if [ "$photos_bad" -ne 0 ]; then note="photo originals did not verify"; fi
if [ "$files_bad" -ne 0 ]; then
  if [ "$photos_bad" -ne 0 ]; then note="photo originals and stored files did not verify"; else note="stored files did not verify"; fi
fi
if [ "$reconciled" -ne 0 ] || [ "$bad" -ne 0 ]; then exit 1; fi
