#!/bin/sh
# Rooftec nightly backup (T9; docs/spec/backup-restore.md; runbook: ops/backup/README.md).
#
#   1. Records a run, then holds one database snapshot while pg_dump saves exactly that snapshot. The same
#      snapshot gives the facts the restore drill checks against, and the list of synced photos.
#   2. Encrypts the dump and the facts with age, to the public keys in recipients.txt. The server never holds
#      the private key. With no key, the run stays local-only: the dump stays on this server, nothing goes
#      offsite and no photo is marked durable.
#   3. Mirrors each photo original, checked against its SHA-256 and encrypted as its own file. Originals never
#      change (content-addressed), so only new ones are written.
#   4. Copies the new files to each offsite remote and verifies them there (rclone).
#   5. Marks the photos inside this backup durable once at least one remote verified: the phones may let go.
#   6. Records the outcome, which Owner/Admin sees in the app, and keeps the newest KEEP_DUMPS local dumps.
#
# Settings: environment variables, or the file BACKUP_ENV (default /var/lib/rooftec/backups/backup.env),
# which the systemd unit reads too.
#   BACKUP_DIR         backups folder                           default /var/lib/rooftec/backups
#   ROOFTEC_PHOTOS     the photo originals on this host          default /var/lib/rooftec/photos
#   BACKUP_RECIPIENTS  age public keys, one per line             default $BACKUP_DIR/recipients.txt
#   RCLONE_REMOTES     offsite remotes, space-separated          default none, e.g. "r2:rooftec-backups b2:rooftec-backups"
#   KEEP_DUMPS         local dumps to keep                       default 14
#   ROOFTEC_CLI        the app's CLI                             default docker compose … exec -T app node server/cli.js
#   ROOFTEC_PG_DUMP    a custom-format pg_dump of the live database to stdout (this script adds --snapshot)
#                                                                default docker compose … exec -T db pg_dump …
set -eu

here=$(cd "$(dirname "$0")" && pwd)
BACKUP_ENV="${BACKUP_ENV:-/var/lib/rooftec/backups/backup.env}"
# shellcheck disable=SC1090
if [ -f "$BACKUP_ENV" ]; then . "$BACKUP_ENV"; fi
BACKUP_DIR="${BACKUP_DIR:-/var/lib/rooftec/backups}"
ROOFTEC_PHOTOS="${ROOFTEC_PHOTOS:-/var/lib/rooftec/photos}"
BACKUP_RECIPIENTS="${BACKUP_RECIPIENTS:-$BACKUP_DIR/recipients.txt}"
RCLONE_REMOTES="${RCLONE_REMOTES:-}"
KEEP_DUMPS="${KEEP_DUMPS:-14}"
compose="docker compose -f ${COMPOSE_FILE:-$here/../../deploy/docker-compose.yml}"
ROOFTEC_CLI="${ROOFTEC_CLI:-$compose exec -T app node server/cli.js}"
ROOFTEC_PG_DUMP="${ROOFTEC_PG_DUMP:-$compose exec -T db pg_dump -U rooftec -d rooftec --format=custom --no-owner}"

cli() { eval "$ROOFTEC_CLI" '"$@"'; }
dump_live() { eval "$ROOFTEC_PG_DUMP" '"$@"'; }

umask 077
mkdir -p "$BACKUP_DIR/db" "$BACKUP_DIR/photos"
work=$(mktemp -d "$BACKUP_DIR/.run.XXXXXX")

run_id=""
holding=""
status="failed"
detail=""
step="starting"
snapshot_at=""
encrypted="no"
verified=""
dump_name=""
dump_sha=""
photos_total=0
photos_copied=0
marked=0
problems=""

finish() {
  code=$?
  if [ -n "$holding" ]; then exec 3>&-; fi
  if [ "$status" = "failed" ] && [ -z "$detail" ]; then detail="stopped while $step (exit $code)"; fi
  if [ -n "$run_id" ]; then
    cli backup-finish "$run_id" --status "$status" --snapshot-at "$snapshot_at" --encrypted "$encrypted" \
      --remotes "$verified" --dump-file "$dump_name" --dump-sha256 "$dump_sha" --photos-in-backup "$photos_total" \
      --photos-copied "$photos_copied" --marked "$marked" --detail "$detail" >/dev/null \
      || echo "backup: could not record the outcome in the database" >&2
  fi
  rm -rf "$work"
  echo "backup $status: $detail"
  if [ "$status" = "failed" ]; then exit 1; fi
  exit 0
}
trap finish EXIT
trap 'exit 1' INT TERM HUP

step="recording the run"
run_id=$(cli backup-start) || { detail="the run could not be recorded in the database"; exit 1; }
run_id=$(printf '%s\n' "$run_id" | tail -n 1)
case "$run_id" in
  ????????-????-????-????-????????????) ;;
  *) detail="the database did not return a run id"; run_id=""; exit 1 ;;
esac
# Recorded first, so a bad setting shows up in the app instead of failing silently. Zero would prune the dump
# this run is about to write, the only copy when nothing goes offsite.
case "$KEEP_DUMPS" in
  '' | *[!0-9]*) detail="KEEP_DUMPS must be a whole number of 1 or more (it is '$KEEP_DUMPS')"; exit 1 ;;
esac
if [ "$KEEP_DUMPS" -lt 1 ]; then detail="KEEP_DUMPS must be a whole number of 1 or more (it is '$KEEP_DUMPS')"; exit 1; fi

# ---------- 1. one snapshot: the dump, its facts and its photos ----------
step="taking the snapshot"
mkfifo "$work/hold"
cli backup-snapshot < "$work/hold" > "$work/snapshot.txt" 2> "$work/snapshot.err" &
holder=$!
exec 3> "$work/hold"
holding=1
waited=0
until grep -q '^READY$' "$work/snapshot.txt" 2>/dev/null; do
  if ! kill -0 "$holder" 2>/dev/null; then
    detail="the snapshot could not be taken: $(tail -n 3 "$work/snapshot.err" | tr '\n' ' ')"
    exit 1
  fi
  waited=$((waited + 1))
  if [ "$waited" -gt 3000 ]; then detail="the snapshot did not start within 10 minutes"; exit 1; fi
  sleep 0.2
done
snapshot=$(sed -n 's/^SNAPSHOT //p' "$work/snapshot.txt")
snapshot_at=$(sed -n 's/^SNAPSHOT_AT //p' "$work/snapshot.txt")
sed -n 's/^FACTS //p' "$work/snapshot.txt" > "$work/facts.json"
sed -n 's/^PHOTO //p' "$work/snapshot.txt" > "$work/photos.txt"
photos_total=$(wc -l < "$work/photos.txt" | tr -d ' ')

stamp=$(date -u +%Y%m%dT%H%M%SZ)
base="rooftec-$stamp"
step="dumping the database"
dump_live --snapshot="$snapshot" > "$work/$base.dump"
exec 3>&-
holding=""
wait "$holder"

# ---------- 2. encryption: only public keys live on this server ----------
step="encrypting the dump"
if [ -s "$BACKUP_RECIPIENTS" ]; then
  age -R "$BACKUP_RECIPIENTS" -o "$work/$base.dump.age" "$work/$base.dump"
  age -R "$BACKUP_RECIPIENTS" -o "$work/$base.facts.json.age" "$work/facts.json"
  rm -f "$work/$base.dump" "$work/facts.json"
  files="$base.dump.age $base.facts.json.age"
  encrypted="yes"
  dump_name="$base.dump.age"
else
  mv "$work/facts.json" "$work/$base.facts.json"
  files="$base.dump $base.facts.json"
  dump_name="$base.dump"
fi
# shellcheck disable=SC2086
(cd "$work" && sha256sum $files > "$base.sha256")
dump_sha=$(sha256sum < "$work/$dump_name" | cut -d ' ' -f 1)
for f in $files "$base.sha256"; do mv "$work/$f" "$BACKUP_DIR/db/$f"; done

# ---------- 3. the photo mirror: each original checked, then encrypted on its own ----------
step="mirroring photos"
: > "$work/in-backup.txt"
# A run stopped mid-encryption leaves a .part file; it is never a finished copy and never goes offsite.
find "$BACKUP_DIR/photos" -type f -name '*.part' -exec rm -f {} +
if [ "$encrypted" = "yes" ]; then
  while read -r id key sha; do
    case "$key" in
      companies/*/photos/??/*) ;;
      *) problems="$problems; photo $id has an unexpected key"; continue ;;
    esac
    case "$key" in *..*) problems="$problems; photo $id has an unexpected key"; continue ;; esac
    dst="$BACKUP_DIR/photos/$key.age"
    if [ ! -f "$dst" ]; then
      src="$ROOFTEC_PHOTOS/$key"
      if [ ! -f "$src" ]; then problems="$problems; photo $id's original is missing on the server"; continue; fi
      if [ "$(sha256sum < "$src" | cut -d ' ' -f 1)" != "$sha" ]; then problems="$problems; photo $id's original does not match its SHA-256"; continue; fi
      mkdir -p "$(dirname "$dst")"
      age -R "$BACKUP_RECIPIENTS" -o "$dst.part" "$src"
      mv "$dst.part" "$dst"
      photos_copied=$((photos_copied + 1))
    fi
    echo "$id" >> "$work/in-backup.txt"
  done < "$work/photos.txt"
fi

# ---------- 4. offsite copies, verified ----------
step="copying offsite"
# Dumps are named by their time, so an existing one never changes (--immutable). Photo copies may be replaced:
# age output differs on every run, so a mirror rebuilt after a lost disk no longer matches the remote byte for
# byte, and a replacement only ever swaps one encrypted copy of a SHA-256-checked original for another.
if [ "$encrypted" = "yes" ]; then
  for remote in $RCLONE_REMOTES; do
    if rclone copy --immutable --include "$base.*" "$BACKUP_DIR/db" "$remote/db" \
      && rclone copy --exclude '*.part' "$BACKUP_DIR/photos" "$remote/photos" \
      && rclone check --one-way --include "$base.*" "$BACKUP_DIR/db" "$remote/db" \
      && rclone check --one-way --exclude '*.part' "$BACKUP_DIR/photos" "$remote/photos"; then
      verified="${verified:+$verified }$remote"
    else
      problems="$problems; the offsite copy to $remote failed"
    fi
  done
fi

# ---------- 5. durable: inside a completed, verified offsite backup ----------
step="marking photos durable"
if [ -n "$verified" ]; then
  if out=$(cli mark-durable < "$work/in-backup.txt"); then
    marked=$(printf '%s\n' "$out" | tail -n 1)
  else
    problems="$problems; marking the photos durable failed"
  fi
fi

# ---------- 6. outcome and retention ----------
step="pruning old dumps"
ls -1 "$BACKUP_DIR/db" | sed -n 's/^\(rooftec-[0-9]*T[0-9]*Z\)\.sha256$/\1/p' | sort -r | tail -n "+$((KEEP_DUMPS + 1))" \
  | while read -r old; do rm -f "$BACKUP_DIR/db/$old".*; done

summary="$photos_total photos in the backup, $photos_copied new, $marked marked durable"
if [ -n "$problems" ]; then
  status="failed"
  detail="${problems#; }. $summary"
elif [ "$encrypted" != "yes" ]; then
  status="local_only"
  detail="no age public key in $BACKUP_RECIPIENTS: the dump stays on this server, unencrypted; nothing went offsite and no photo was marked durable"
elif [ -z "$verified" ]; then
  status="local_only"
  detail="no offsite remote is set (RCLONE_REMOTES): photos stay on the phones. $summary"
else
  status="ok"
  detail="offsite: $verified. $summary"
fi
