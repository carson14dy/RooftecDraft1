#!/bin/sh
# Runs ON THE SERVER, as root, from the deploy workflow's one command through AWS Systems Manager (A53; plan 3.5, 3.6).
# The package carries this file, so it is read, shellchecked and tested like the rest of the code.
#
#   remote-deploy.sh deploy <commit> <unpacked package folder>
#       1. replaces /opt/siouxfallsapp with the package, keeping deploy/.env (the server's secret file; it is never in
#          the package and a deploy never touches it);
#       2. makes the photo and backup folders, the backup tools and the nightly backup timer;
#       3. builds with both images tagged with the commit, keeps this release's compose files under
#          /var/lib/rooftec/releases/<tag>/ (a rollback runs the old release's own files), then starts the stack while
#          holding the backup's lock, so a running backup is not cut off by the database restart;
#       4. runs the smoke test: /healthz must answer with the database "ok";
#       5. records the tag as the last good one, keeps the one before it, and removes older images.
#   remote-deploy.sh previous
#       restarts the last good image that is already on the server, with no build and no package (rollback, plan 3.6),
#       using that release's saved compose files.
#       If the last deploy never passed its smoke test, that is the image before it; otherwise it is the one before the
#       current release. Press it twice and you are back on the release you left. Data is not rolled back: the app's
#       database migrations only go forward, so a rollback over a migration is for a restore (ops/backup/README.md).
#
# Settings (environment, for tests): APP_DIR (/opt/siouxfallsapp), STATE_FILE (/var/lib/rooftec/deploy-state),
# DATA_DIR (/var/lib/rooftec), DOCKER (docker), OWNER (ubuntu:ubuntu), DATA_UID and DATA_GID (1000), SYSTEMD (1; 0 skips
# the timer), SMOKE_RETRIES (12), SMOKE_WAIT (5 seconds).
set -eu

APP_DIR="${APP_DIR:-/opt/siouxfallsapp}"
DATA_DIR="${DATA_DIR:-/var/lib/rooftec}"
STATE_FILE="${STATE_FILE:-$DATA_DIR/deploy-state}"
DOCKER="${DOCKER:-docker}"
OWNER="${OWNER:-ubuntu:ubuntu}"
DATA_UID="${DATA_UID:-1000}"
DATA_GID="${DATA_GID:-1000}"
SYSTEMD="${SYSTEMD:-1}"
SMOKE_RETRIES="${SMOKE_RETRIES:-12}"
SMOKE_WAIT="${SMOKE_WAIT:-5}"
BACKUP_LOCK="${BACKUP_LOCK:-$DATA_DIR/backups/.lock}"
RELEASES="${RELEASES:-$DATA_DIR/releases}"

mode="${1:-}"

say() { printf '== %s\n' "$*"; }
die() { printf 'deploy failed: %s\n' "$*" >&2; exit 1; }

# The state file holds three lines: current= (the tag last started), good= (the last tag that passed its smoke test)
# and previous= (the good tag before that).
state() {
  if [ -f "$STATE_FILE" ]; then sed -n "s/^$1=//p" "$STATE_FILE" | tail -n 1; fi
}
write_state() {
  mkdir -p "$(dirname "$STATE_FILE")"
  printf 'current=%s\ngood=%s\nprevious=%s\n' "$1" "$2" "$3" > "$STATE_FILE.new"
  mv "$STATE_FILE.new" "$STATE_FILE"
}

# A tag is a commit id (or "local"): nothing that could change what the shell reads.
valid_tag() {
  case "$1" in
    '' | *[!0-9a-zA-Z._-]*) return 1 ;;
  esac
}

# The folder whose compose files run: the installed deploy/ folder, or a saved release's (rollback).
cdir="$APP_DIR/deploy"
compose() { (cd "$cdir" && ROOFTEC_IMAGE_TAG="$tag" "$DOCKER" compose "$@"); }

# Starts the stack from images that exist, holding the backup's lock (the backup script takes the same lock and skips
# its night if a deploy holds it; a deploy waits up to 30 minutes for a running backup to finish).
start_stack() {
  (
    mkdir -p "$(dirname "$BACKUP_LOCK")"
    exec 9> "$BACKUP_LOCK"
    flock -w 1800 9 || { echo "a backup is still running after 30 minutes; nothing was restarted" >&2; exit 1; }
    compose up -d --no-build --remove-orphans --wait --wait-timeout 180 && compose ps
  )
}

hint() { echo "Run the workflow again with \"previous image\" to go back to the last good release." >&2; }

smoke() {
  tries=0
  while :; do
    if out=$(compose exec -T app node -e "fetch('http://127.0.0.1:3000/healthz').then((r) => r.json()).then((j) => { console.log(JSON.stringify(j)); process.exit(j.db === 'ok' ? 0 : 1); }).catch(() => process.exit(1))" 2>&1); then
      echo "$out"
      return 0
    fi
    tries=$((tries + 1))
    if [ "$tries" -ge "$SMOKE_RETRIES" ]; then
      echo "$out"
      return 1
    fi
    sleep "$SMOKE_WAIT"
  done
}

# Removes every rooftec image tag, and saved release, except the ones the state file still needs (current, good and
# previous), then unused layers. Failed builds are pruned the same way once they are no longer current.
prune_from_state() {
  prune_images "$(state current)" "$(state good)" "$(state previous)"
}
prune_images() {
  keep=""
  for t in "$@"; do keep="$keep $t"; done
  if [ -d "$RELEASES" ]; then
    for d in "$RELEASES"/*; do
      [ -d "$d" ] || continue
      case " $keep " in *" $(basename "$d") "*) ;; *) rm -rf "$d" ;; esac
    done
  fi
  for repo in rooftec-app rooftec-db; do
    "$DOCKER" image ls --format '{{.Tag}}' "$repo" 2> /dev/null | while read -r t; do
      case " $keep " in *" $t "*) ;; *) "$DOCKER" image rm "$repo:$t" > /dev/null 2>&1 || true ;; esac
    done
  done
  "$DOCKER" image prune -f > /dev/null 2>&1 || true
}

case "$mode" in
  deploy)
    commit="${2:-}"
    src="${3:-}"
    valid_tag "$commit" || die "the commit '$commit' is not usable as an image tag"
    [ -d "$src/deploy" ] || die "no unpacked package at '$src'"
    [ -f "$APP_DIR/deploy/.env" ] || die "$APP_DIR/deploy/.env is missing: write the server's secret file first (infra/aws/README.md, step 7)"
    tag="$commit"
    prev_good=$(state good)
    prev_previous=$(state previous)

    say "unpacking the package into $APP_DIR (deploy/.env stays)"
    rm -rf "$APP_DIR.new" "$APP_DIR.old"
    mkdir -p "$APP_DIR.new"
    cp -a "$src/." "$APP_DIR.new/"
    rm -f "$APP_DIR.new/deploy/.env"
    cp -a "$APP_DIR/deploy/.env" "$APP_DIR.new/deploy/.env"
    chown -R "$OWNER" "$APP_DIR.new"
    mv "$APP_DIR" "$APP_DIR.old"
    mv "$APP_DIR.new" "$APP_DIR"
    rm -rf "$APP_DIR.old"

    say "making the photo and backup folders (uid 1000 is node in the app image and ubuntu on the host)"
    install -d -o "$DATA_UID" -g "$DATA_GID" -m 0750 "$DATA_DIR" "$DATA_DIR/photos" "$DATA_DIR/backups"

    say "the backup tools and the nightly timer"
    if ! command -v age > /dev/null || ! command -v rclone > /dev/null; then
      apt-get update -q && DEBIAN_FRONTEND=noninteractive apt-get install -y -q age rclone
    fi
    if [ "$SYSTEMD" = 1 ]; then
      install -m 0644 "$APP_DIR/ops/backup/rooftec-backup.service" "$APP_DIR/ops/backup/rooftec-backup.timer" /etc/systemd/system/
      systemctl daemon-reload
      systemctl enable --now rooftec-backup.timer
    fi

    say "building the images, tagged $tag"
    write_state "$tag" "$prev_good" "$prev_previous"
    # Whatever happens next, older and failed images and saved releases are pruned to what the state file keeps.
    trap prune_from_state EXIT
    if ! compose build; then
      echo "The build failed; the running stack was not touched." >&2
      hint
      exit 1
    fi
    mkdir -p "$RELEASES/$tag"
    rm -rf "$RELEASES/$tag/deploy"
    mkdir -p "$RELEASES/$tag/deploy"
    (cd "$APP_DIR/deploy" && tar -cf - --exclude=./.env .) | tar -xf - -C "$RELEASES/$tag/deploy"
    say "starting the stack (waiting for a running backup first)"
    if ! start_stack; then
      echo "The stack did not become healthy." >&2
      hint
      exit 1
    fi

    say "smoke test: /healthz with the database ok"
    if ! smoke; then
      echo "The smoke test failed. The last good image is ${prev_good:-none}." >&2
      hint
      exit 1
    fi

    # Passed: this tag is the good one; the good one before it is kept for the rollback.
    if [ "$prev_good" = "$tag" ]; then new_previous="$prev_previous"; else new_previous="$prev_good"; fi
    write_state "$tag" "$tag" "$new_previous"
    prune_from_state
    say "deployed $tag; previous image: ${new_previous:-none}"
    ;;

  previous)
    [ -f "$APP_DIR/deploy/.env" ] || die "$APP_DIR/deploy/.env is missing"
    cur=$(state current)
    good=$(state good)
    previous=$(state previous)
    if [ -n "$cur" ] && [ "$cur" != "$good" ] && [ -n "$good" ]; then
      target="$good"
    else
      target="$previous"
    fi
    [ -n "$target" ] || die "there is no earlier image on this server yet (state: current='$cur' good='$good' previous='$previous')"
    valid_tag "$target" || die "the recorded tag '$target' is not usable"
    "$DOCKER" image inspect "rooftec-app:$target" > /dev/null 2>&1 || die "the image rooftec-app:$target is no longer on this server"
    "$DOCKER" image inspect "rooftec-db:$target" > /dev/null 2>&1 || die "the image rooftec-db:$target is no longer on this server"
    tag="$target"
    [ -f "$RELEASES/$tag/deploy/docker-compose.yml" ] || die "the saved compose files of release $tag are missing from $RELEASES"
    # The old release's own compose files run, with the server's secret file copied in for the run only.
    cdir="$RELEASES/$tag/deploy"
    cp -p "$APP_DIR/deploy/.env" "$cdir/.env"
    trap 'rm -f "$cdir/.env"' EXIT
    say "restarting the last good image, $tag (no build)"
    # The attempt is on record first: if it fails, the next press goes to the good release.
    write_state "$tag" "$good" "$previous"
    if ! start_stack; then
      echo "The stack did not become healthy on $tag." >&2
      exit 1
    fi
    say "smoke test: /healthz with the database ok"
    smoke || die "the smoke test failed on $tag"
    # What we left becomes the "previous" one, so a second press returns to it; a failed release is not kept.
    if [ "$cur" != "$good" ]; then left="$previous"; else left="$cur"; fi
    write_state "$tag" "$tag" "$left"
    prune_from_state
    say "running $tag; previous image: ${left:-none}"
    ;;

  *)
    echo "usage: remote-deploy.sh deploy <commit> <unpacked package folder> | previous" >&2
    exit 2
    ;;
esac
