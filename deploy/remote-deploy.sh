#!/bin/sh
# Runs ON THE SERVER, as root, from the deploy workflow's one command through AWS Systems Manager (A53; plan 3.5, 3.6).
# The package carries this file, so it is read, shellchecked and tested like the rest of the code.
#
#   remote-deploy.sh deploy <commit> <unpacked package folder>
#       1. replaces /opt/siouxfallsapp with the package, keeping deploy/.env (the server's secret file; it is never in
#          the package and a deploy never touches it);
#       2. makes the photo and backup folders, the backup tools and the nightly backup timer;
#       3. builds and starts the stack with both images tagged with the commit;
#       4. runs the smoke test: /healthz must answer with the database "ok";
#       5. records the tag as the last good one, keeps the one before it, and removes older images.
#   remote-deploy.sh previous
#       restarts the last good image that is already on the server, with no build and no package (rollback, plan 3.6).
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

compose() { (cd "$APP_DIR/deploy" && ROOFTEC_IMAGE_TAG="$tag" "$DOCKER" compose "$@"); }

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

# Removes every rooftec image tag except the ones the state file still needs, then unused layers.
prune_images() {
  keep=""
  for t in "$@"; do keep="$keep $t"; done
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
    prev_current=$(state current)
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

    say "building and starting the stack, images tagged $tag"
    write_state "$tag" "$prev_good" "$prev_previous"
    compose up -d --build --remove-orphans --wait --wait-timeout 180
    compose ps

    say "smoke test: /healthz with the database ok"
    if ! smoke; then
      echo "The smoke test failed. The last good image is $prev_good: run the workflow again with \"previous image\"." >&2
      exit 1
    fi

    # Passed: this tag is the good one; the good one before it is kept for the rollback.
    if [ "$prev_good" = "$tag" ]; then new_previous="$prev_previous"; else new_previous="$prev_good"; fi
    write_state "$tag" "$tag" "$new_previous"
    prune_images "$tag" "$new_previous" "$prev_current"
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
    say "restarting the last good image, $tag (no build)"
    compose up -d --no-build --remove-orphans --wait --wait-timeout 180
    compose ps
    say "smoke test: /healthz with the database ok"
    smoke || die "the smoke test failed on $tag"
    # What we left becomes the "previous" one, so a second press returns to it.
    left="$cur"
    if [ "$left" = "$tag" ]; then left="$previous"; fi
    write_state "$tag" "$tag" "$left"
    say "running $tag; previous image: ${left:-none}"
    ;;

  *)
    echo "usage: remote-deploy.sh deploy <commit> <unpacked package folder> | previous" >&2
    exit 2
    ;;
esac
