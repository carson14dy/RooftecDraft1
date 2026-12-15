#!/bin/sh
# Rooftec nightly backup (T9; docs/spec/backup-restore.md; runbook: ops/backup/README.md).
#
#   1. Records a run, then holds one database snapshot while pg_dump saves exactly that snapshot. The same
#      snapshot gives the facts the restore drill checks against, and the list of synced photos.
#   2. Encrypts the dump and the facts with age, to the public keys in recipients.txt. The server never holds
#      the private key. With no key, the run stays local-only: the dump stays on this server, nothing goes
#      offsite and no photo is marked durable.
#   3. Keeps an encrypted mirror of every original the app stores, one file per original: the synced photos, and
#      (owner 8) the job files and crew papers, the model files (ended ones too) and the Roof Layer Studio files. A copy counts only when its
#      sidecar (<copy>.meta) vouches for it: the copy's own SHA-256 and the key set it was encrypted to. A copy
#      that fails (a crash left it short, the disk changed it, the keys changed) is encrypted again from the
#      original, which is checked against its SHA-256 first. Every copy is flushed to disk before it is named.
#   4. Copies the mirror and the dump to each offsite remote and verifies them there (rclone): first the S3 backup
#      bucket, reached through the server's own role (BACKUP_BUCKET, no key anywhere), then a second time to the
#      storage account outside AWS (SECOND_COPY_REMOTES). Without second-copy settings the run still succeeds and
#      records "not configured"; a second copy that fails fails the run, which raises the backup notice.
#   5. Marks the photos inside this backup durable once at least one remote verified: the phones may let go. The
#      other files have no durable mark (no phone holds them); a file that could not be mirrored fails the run.
#   6. Records the outcome, which Owner/Admin sees in the app, the free disk space and the second copy's result,
#      and keeps the newest KEEP_DUMPS local dumps.
# With the S3 photo store on (PHOTO_BUCKET), the night's new originals are read from the photo bucket through the
# server's role instead of from the local disk. Nothing is ever written to or deleted from the photo bucket.
# One run at a time: a run that finds another still going stops at once and records nothing.
#
# Settings: environment variables, or the file BACKUP_ENV (default /var/lib/rooftec/backups/backup.env),
# which the systemd unit reads too.
#   BACKUP_DIR         backups folder                           default /var/lib/rooftec/backups
#   ROOFTEC_PHOTOS     the originals on this host (the app's BLOB_DIR: photos and every other file)
#                                                                default /var/lib/rooftec/photos
#   PHOTO_BUCKET       the S3 photo bucket; when set, originals are read from it through the server's role
#                                                                default unset (the disk above is the source)
#   AWS_REGION         the region of the S3 buckets              default us-east-2
#   BACKUP_BUCKET      the S3 backup bucket, the first offsite copy, through the server's role (no key)
#                                                                default unset
#   BACKUP_RECIPIENTS  age public keys, one per line             default $BACKUP_DIR/recipients.txt
#   RCLONE_REMOTES     more offsite remotes, space-separated     default none
#   SECOND_COPY_REMOTES  the second copy, in the storage account outside AWS (Carson creates it), e.g.
#                      "b2:rooftec-backups" or "r2:rooftec-backups"; its key lives in rclone's own config,
#                      never here                                default none: the run records "not configured"
#   PHOTO_SOURCE       test and recovery override: an rclone location to read originals from, instead of
#                      PHOTO_BUCKET or the disk
#   KEEP_DUMPS         local dumps to keep, 1 or more            default 14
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
SECOND_COPY_REMOTES="${SECOND_COPY_REMOTES:-}"
AWS_REGION="${AWS_REGION:-us-east-2}"
BACKUP_BUCKET="${BACKUP_BUCKET:-}"
PHOTO_BUCKET="${PHOTO_BUCKET:-}"
PHOTO_SOURCE="${PHOTO_SOURCE:-}"
KEEP_DUMPS="${KEEP_DUMPS:-14}"
compose="docker compose -f ${COMPOSE_FILE:-$here/../../deploy/docker-compose.yml}"
ROOFTEC_CLI="${ROOFTEC_CLI:-$compose exec -T app node server/cli.js}"
ROOFTEC_PG_DUMP="${ROOFTEC_PG_DUMP:-$compose exec -T db pg_dump -U rooftec -d rooftec --format=custom --no-owner}"

# An S3 bucket reached with the server's role: rclone reads the short-lived credentials itself (env_auth), so no key
# is in any file. no_check_bucket: the role cannot create or list buckets, only use the one it is given.
s3_remote() { printf ':s3,provider=AWS,env_auth=true,region=%s,no_check_bucket=true:%s' "$AWS_REGION" "$1"; }
if [ -n "$BACKUP_BUCKET" ]; then RCLONE_REMOTES="$(s3_remote "$BACKUP_BUCKET")${RCLONE_REMOTES:+ $RCLONE_REMOTES}"; fi
photo_base=""
if [ -n "$PHOTO_SOURCE" ]; then photo_base="$PHOTO_SOURCE"; elif [ -n "$PHOTO_BUCKET" ]; then photo_base=$(s3_remote "$PHOTO_BUCKET"); fi

cli() { eval "$ROOFTEC_CLI" '"$@"'; }
dump_live() { eval "$ROOFTEC_PG_DUMP" '"$@"'; }
sha_of() { sha256sum < "$1" | cut -d ' ' -f 1; }

umask 077
mkdir -p "$BACKUP_DIR/db" "$BACKUP_DIR/photos"

# One run at a time (the timer, a manual start, a slow night running into the next).
exec 9> "$BACKUP_DIR/.lock"
if ! flock -n 9; then
  echo "backup skipped: another run is still going"
  exit 0
fi
# Under the lock, anything a run left behind is from a run that stopped: its work folder and half-written copies.
find "$BACKUP_DIR" -maxdepth 1 -type d -name '.run.*' -exec rm -rf {} +
find "$BACKUP_DIR/photos" -type f -name '*.part*' -exec rm -f {} +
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
files_total=0
files_in=0
files_copied=0
marked=0
problems=""
keep_ok=""
second=""

# Keeps the newest KEEP_DUMPS dumps, whatever the run's outcome; the newest is always this run's own.
prune() {
  if [ -z "$keep_ok" ]; then return 0; fi
  ls -1 "$BACKUP_DIR/db" | sed -n 's/^\(rooftec-[0-9]*T[0-9]*Z\)\.sha256$/\1/p' | sort -r | tail -n "+$((KEEP_DUMPS + 1))" \
    | while read -r old; do rm -f "$BACKUP_DIR/db/$old".*; done
}

finish() {
  code=$?
  if [ -n "$holding" ]; then exec 3>&-; fi
  if [ "$status" = "failed" ] && [ -z "$detail" ]; then detail="stopped while $step (exit $code)"; fi
  prune || true
  # Free and total bytes on the backups disk, as the run leaves it (empty when df cannot say).
  free=$(df -Pk "$BACKUP_DIR" 2>/dev/null | awk 'NR == 2 { printf "%.0f", $4 * 1024 }') || free=""
  total=$(df -Pk "$BACKUP_DIR" 2>/dev/null | awk 'NR == 2 { printf "%.0f", $2 * 1024 }') || total=""
  if [ -n "$run_id" ]; then
    cli backup-finish "$run_id" --status "$status" --snapshot-at "$snapshot_at" --encrypted "$encrypted" \
      --remotes "$verified" --dump-file "$dump_name" --dump-sha256 "$dump_sha" --photos-in-backup "$photos_total" \
      --photos-copied "$photos_copied" --marked "$marked" --detail "$detail" \
      --free-disk-bytes "$free" --disk-total-bytes "$total" --second-copy "$second" >/dev/null \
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
keep_ok=1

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
sed -n 's/^FILE //p' "$work/snapshot.txt" > "$work/files.txt"
files_total=$(wc -l < "$work/files.txt" | tr -d ' ')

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
  # The key set's fingerprint: copies encrypted to another set are encrypted again.
  keys=$(grep -v '^[[:space:]]*#' "$BACKUP_RECIPIENTS" | tr -d ' \t\r' | grep -v '^$' | sort -u | sha256sum | cut -c 1-16)
else
  mv "$work/facts.json" "$work/$base.facts.json"
  files="$base.dump $base.facts.json"
  dump_name="$base.dump"
fi
# shellcheck disable=SC2086
(cd "$work" && sha256sum $files > "$base.sha256")
dump_sha=$(sha_of "$work/$dump_name")
# shellcheck disable=SC2086
(cd "$work" && sync $files "$base.sha256")
for f in $files "$base.sha256"; do mv "$work/$f" "$BACKUP_DIR/db/$f"; done
sync "$BACKUP_DIR/db"

# ---------- 3. the mirror of every stored original: each copy vouched for by its sidecar ----------
# Photos, and since owner 8 every other original the app stores (job files, model files, studio files). They share one
# folder because they share one key scheme: the same bytes are one original and one copy.
step="mirroring photos and files"
: > "$work/in-backup.txt"

# A copy counts when its sidecar names the current key set and the copy's own SHA-256.
copy_ok() {
  [ -f "$1" ] && [ -f "$1.meta" ] || return 1
  read -r want_sha want_keys < "$1.meta" || return 1
  [ "$want_keys" = "$keys" ] && [ "$(sha_of "$1")" = "$want_sha" ]
}
# A copy readable by some earlier key set: its sidecar still matches its bytes.
copy_intact() {
  [ -f "$1" ] && [ -f "$1.meta" ] || return 1
  read -r want_sha _ < "$1.meta" || return 1
  [ "$(sha_of "$1")" = "$want_sha" ]
}
# Encrypts $1 into $2: a temporary name unique to this run, flushed to disk, then renamed; the sidecar the same.
encrypt_copy() {
  part="$2.part.$$"
  age -R "$BACKUP_RECIPIENTS" -o "$part" "$1"
  sync "$part"
  printf '%s %s\n' "$(sha_of "$part")" "$keys" > "$part.meta"
  sync "$part.meta"
  mv "$part" "$2"
  mv "$part.meta" "$2.meta"
  sync "$(dirname "$2")"
}

# Mirrors one original: $1 what it is (photo, job file, model file, studio file), $2 its id, $3 its key, $4 its SHA-256.
# Sets `held` when a vouched copy holds it, and `copied` when this run encrypted that copy; otherwise records the
# problem. It always returns 0 and is never called as a condition, so `set -e` still stops the run on any failed
# command inside it (an age or sync that fails must not leave a copy behind).
mirror_one() {
  what="$1"; oid="$2"; okey="$3"; osha="$4"; held=""; copied=""
  case "$okey" in
    companies/*/photos/??/*) ;;
    companies/*/areas/*/photos/??/*) ;;
    *) problems="$problems; $what $oid has an unexpected key"; return 0 ;;
  esac
  case "$okey" in *..*) problems="$problems; $what $oid has an unexpected key"; return 0 ;; esac
  dst="$BACKUP_DIR/photos/$okey.age"
  if copy_ok "$dst"; then held=1; return 0; fi
  if [ -n "$photo_base" ]; then
    # The S3 store: read this one original through the server's role (get only; the role cannot list or delete).
    src="$work/original"
    rm -f "$src"
    rclone copyto --retries 2 --low-level-retries 3 "$photo_base/$okey" "$src" 2> "$work/rclone-photo.err" || rm -f "$src"
    gone="could not be read from the photo bucket"
  else
    src="$ROOFTEC_PHOTOS/$okey"
    gone="is missing on the server"
  fi
  if [ ! -f "$src" ]; then
    if copy_intact "$dst"; then
      # Still a good copy for an earlier key set; keep it, but the original is needed to move it to the new keys.
      problems="$problems; $what $oid's original $gone and its backup copy is encrypted to an earlier key set"
    else
      # An unvouched copy must never replace a good offsite copy.
      rm -f "$dst" "$dst.meta"
      problems="$problems; $what $oid's original $gone"
    fi
    return 0
  fi
  if [ "$(sha_of "$src")" != "$osha" ] && [ -n "$photo_base" ]; then
    # The bucket's object is not touched (the role cannot change it, and the bucket keeps old versions). Nothing
    # from it is encrypted or marked durable, and a good earlier copy stays.
    rm -f "$src"
    if ! copy_intact "$dst"; then rm -f "$dst" "$dst.meta"; fi
    problems="$problems; $what $oid's original in the photo bucket does not match its SHA-256 (left as it is)"
    return 0
  fi
  if [ "$(sha_of "$src")" != "$osha" ]; then
    if ! copy_intact "$dst"; then rm -f "$dst" "$dst.meta"; fi
    if [ "$what" = "photo" ]; then
      # Moved aside, not deleted: the server then reports the original missing, so a phone that still has the
      # photo sends it again (it is not durable, so the phone kept it).
      mv "$src" "$src.corrupt-$stamp"
      problems="$problems; photo $oid's original does not match its SHA-256 (moved aside so the phone sends it again)"
    else
      # No phone holds a copy of a file the server received, so it stays where it is for a person to look at.
      problems="$problems; $what $oid's original does not match its SHA-256 (left in place)"
    fi
    return 0
  fi
  mkdir -p "$(dirname "$dst")"
  encrypt_copy "$src" "$dst"
  if [ -n "$photo_base" ]; then rm -f "$src"; fi
  held=1
  copied=1
  return 0
}

if [ "$encrypted" = "yes" ]; then
  while read -r id key sha; do
    mirror_one photo "$id" "$key" "$sha"
    if [ -n "$held" ]; then
      echo "$id" >> "$work/in-backup.txt"
      if [ -n "$copied" ]; then photos_copied=$((photos_copied + 1)); fi
    fi
  done < "$work/photos.txt"
  # The other stored originals. No phone holds them, so nothing is marked durable for them: they only have to be in the mirror.
  while read -r kind id key sha; do
    case "$kind" in
      job_document) what="job file" ;;
      job_model_file) what="model file" ;;
      studio_import) what="studio file" ;;
      *) what="stored file" ;;
    esac
    mirror_one "$what" "$id" "$key" "$sha"
    if [ -n "$held" ]; then
      files_in=$((files_in + 1))
      if [ -n "$copied" ]; then files_copied=$((files_copied + 1)); fi
    fi
  done < "$work/files.txt"
fi

# ---------- 4. offsite copies, verified ----------
step="copying offsite"
# Dumps are named by their time, so an existing one never changes (--immutable). A photo copy may be replaced:
# the mirror only holds copies its sidecars vouch for, and age output differs on every run, so a copy encrypted
# again (after a lost disk, a crash or new keys) must replace the remote one. Sidecars stay on the server.
# --checksum compares by hash, not modification time, so S3 is not asked for each object's time every night.
copy_offsite() {
  rclone copy --immutable --include "$base.*" "$BACKUP_DIR/db" "$1/db" \
    && rclone copy --checksum --exclude '*.part*' --exclude '*.meta' "$BACKUP_DIR/photos" "$1/photos" \
    && rclone check --one-way --include "$base.*" "$BACKUP_DIR/db" "$1/db" \
    && rclone check --one-way --exclude '*.part*' --exclude '*.meta' "$BACKUP_DIR/photos" "$1/photos"
}
if [ -z "$SECOND_COPY_REMOTES" ]; then second="not_configured"; fi
if [ "$encrypted" = "yes" ]; then
  for remote in $RCLONE_REMOTES; do
    if copy_offsite "$remote"; then
      verified="${verified:+$verified }$remote"
    else
      problems="$problems; the offsite copy to $remote failed"
    fi
  done
  # The second copy, in the storage account outside AWS. A failure here fails the run, so the notice is raised.
  if [ -n "$SECOND_COPY_REMOTES" ]; then
    second="ok"
    for remote in $SECOND_COPY_REMOTES; do
      if copy_offsite "$remote"; then
        verified="${verified:+$verified }$remote"
      else
        second="failed"
        problems="$problems; the second offsite copy to $remote failed"
      fi
    done
  fi
elif [ -n "$SECOND_COPY_REMOTES" ]; then
  second="skipped"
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

# ---------- 6. outcome (pruning happens in finish, for every outcome) ----------
summary="$photos_total photos in the backup, $photos_copied new, $marked marked durable; $files_in of $files_total other stored files in the backup, $files_copied new"
case "$second" in
  not_configured) summary="$summary; second copy: not configured" ;;
  skipped) summary="$summary; second copy: skipped, nothing went offsite" ;;
  ok) summary="$summary; second copy: ok" ;;
  failed) summary="$summary; second copy: failed" ;;
esac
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
