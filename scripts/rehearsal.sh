#!/usr/bin/env bash
# The rehearsal on a desktop (plan A53b; docs/runbooks/local-rehearsal.md): the production stack on this PC, behind
# Caddy's own local CA, for a phone on the same Wi-Fi. Nothing here touches AWS or the firewall.
#
#   scripts/rehearsal.sh up [--tag NAME] [--ip ADDRESS] [--no-build]
#   scripts/rehearsal.sh rollback [--ip ADDRESS]
#   scripts/rehearsal.sh check | seed | backup | ca | down | help
#
# Why this does not call deploy/remote-deploy.sh: that script installs packages with apt, chowns to the ubuntu user,
# writes under /opt and /var/lib/rooftec, enables a systemd timer, and runs the base compose file alone (no override,
# no --env-file, no project name). It needs root on the server. So `up` and `rollback` mirror its state-file and tag
# rules below instead (the same three lines current=, good=, previous=; the same tag characters; a new good tag moves
# the old good one to previous).
set -eu

cd "$(dirname "$0")/.."
ENV_FILE=deploy/.env.rehearsal
WORK=deploy/.rehearsal
STATE_FILE=$WORK/state
MERGED=$WORK/compose.merged.yml
PROJECT=rooftec-rehearsal
LIMIT_MB=2048

dc() {
  docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.yml -f deploy/docker-compose.rehearsal.yml -p "$PROJECT" "$@"
}

say() { printf '== %s\n' "$*"; }
die() { printf 'rehearsal: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
usage: scripts/rehearsal.sh <command>
  up [--tag NAME] [--ip ADDRESS] [--no-build]  build (timed), start, wait for /healthz, record the tag
  check      /healthz, postgis_full_version(), the app's peak memory against the 2 GB limit
  seed       make the synthetic company and print the one-time set-password address
  backup     the real backup and restore drill, into a local folder (needs docker, age, rclone, flock, sh)
  rollback [--ip ADDRESS]  start the previous image tag from the state file (no build)
  ca         copy Caddy's local root certificate out, for the phone
  down       stop, delete the volumes, the rehearsal images, the secrets and the state
Settings come from deploy/.env.rehearsal, made on the first "up" (git-ignored).
EOF
}

# ---- the state file: current= (last started), good= (last that passed its smoke test), previous= (good before that)
state() {
  if [ -f "$STATE_FILE" ]; then sed -n "s/^$1=//p" "$STATE_FILE" | tail -n 1; fi
}
write_state() {
  mkdir -p "$WORK"
  printf 'current=%s\ngood=%s\nprevious=%s\n' "$1" "$2" "$3" > "$STATE_FILE.new"
  mv "$STATE_FILE.new" "$STATE_FILE"
}
valid_tag() {
  case "$1" in
    '' | *[!0-9a-zA-Z._-]*) return 1 ;;
  esac
}

# ---- the env file
env_get() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1; }
env_set() {
  (
    umask 077
    { grep -v "^$1=" "$ENV_FILE" || true; printf '%s=%s\n' "$1" "$2"; } > "$ENV_FILE.new"
    mv "$ENV_FILE.new" "$ENV_FILE"
  )
}
secret() { openssl rand -hex 32; }
need_env() { [ -f "$ENV_FILE" ] || die "no $ENV_FILE yet: run \"scripts/rehearsal.sh up\" first"; }
site() { need_env; env_get SITE_ADDRESS; }

lan_ip() {
  found=""
  if command -v ip > /dev/null 2>&1; then
    found=$(ip route get 1.1.1.1 2> /dev/null | awk '{ for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit } }') || found=""
  fi
  if [ -z "$found" ] && command -v ipconfig > /dev/null 2>&1; then
    found=$(ipconfig getifaddr en0 2> /dev/null) || found=""
  fi
  [ -n "$found" ] || die "could not find this computer's LAN address: pass it with --ip ADDRESS"
  printf '%s' "$found"
}

wait_healthy() {
  say "waiting for https://$1/healthz (up to 120 s)"
  n=0
  while ! out=$(curl -ksf --max-time 5 "https://$1/healthz" 2> /dev/null); do
    n=$((n + 1))
    [ "$n" -lt 24 ] || { echo "no answer from https://$1/healthz" >&2; return 1; }
    sleep 5
  done
  echo "$out"
}

cmd_up() {
  tag=""
  ip=""
  build=1
  while [ $# -gt 0 ]; do
    case "$1" in
      --tag) [ $# -ge 2 ] || die "--tag needs a name"; tag="$2"; shift 2 ;;
      --ip) [ $# -ge 2 ] || die "--ip needs an address"; ip="$2"; shift 2 ;;
      --no-build) build=0; shift ;;
      *) die "unknown option $1" ;;
    esac
  done
  [ -n "$tag" ] || tag=$(git rev-parse --short HEAD)
  valid_tag "$tag" || die "the tag '$tag' is not usable as an image tag"
  command -v docker > /dev/null 2>&1 || die "docker is not installed or not on the PATH"
  docker info > /dev/null 2>&1 || die "the Docker daemon is not running: start Docker Desktop first"
  mkdir -p "$WORK"
  if [ ! -f "$ENV_FILE" ]; then
    say "first run: making $ENV_FILE with random secrets (git-ignored)"
    (
      umask 077
      {
        echo "POSTGRES_PASSWORD=$(secret)"
        echo "BETTER_AUTH_SECRET=$(secret)"
        echo "ROOFTEC_DB_LOGIN_SECRET=$(secret)"
        echo "BETTER_AUTH_URL=https://pending"
        echo "SITE_ADDRESS=pending"
      } > "$ENV_FILE"
    )
  fi
  [ -n "$ip" ] || ip=$(lan_ip)
  say "this computer's address: $ip (written to SITE_ADDRESS and BETTER_AUTH_URL)"
  env_set SITE_ADDRESS "$ip"
  env_set BETTER_AUTH_URL "https://$ip"
  export ROOFTEC_IMAGE_TAG="$tag"
  prev_good=$(state good)
  prev_previous=$(state previous)
  write_state "$tag" "$prev_good" "$prev_previous"
  if [ "$build" = 1 ]; then
    say "building the images, tagged $tag"
    started=$SECONDS
    dc build || die "the build failed; the running stack was not touched"
    echo "build time: $((SECONDS - started)) seconds"
  fi
  say "starting the stack"
  dc up -d --no-build --remove-orphans || die "the stack did not start"
  wait_healthy "$ip" || die "the stack did not become healthy on $tag"
  # Passed: this tag is the good one; the good one before it is kept for the rollback.
  if [ "$prev_good" = "$tag" ]; then new_previous="$prev_previous"; else new_previous="$prev_good"; fi
  write_state "$tag" "$tag" "$new_previous"
  say "running $tag; previous image: ${new_previous:-none}"
}

cmd_check() {
  ip=$(site)
  export ROOFTEC_IMAGE_TAG="${ROOFTEC_IMAGE_TAG:-$(state current)}"
  say "healthz"
  wait_healthy "$ip" || die "healthz did not answer"
  say "postgis_full_version()"
  dc exec -T db psql -U rooftec -d rooftec -tAc "select postgis_full_version()"
  say "the app's peak memory"
  bytes=$(dc exec -T app cat /sys/fs/cgroup/memory.peak 2> /dev/null) \
    || bytes=$(dc exec -T app cat /sys/fs/cgroup/memory/memory.max_usage_in_bytes 2> /dev/null) \
    || die "could not read the app's peak memory from its cgroup"
  awk -v b="$bytes" -v l="$LIMIT_MB" 'BEGIN { printf "app peak memory: %.0f MB of the %d MB limit\n", b / 1048576, l }'
}

cmd_seed() {
  ip=$(site)
  export ROOFTEC_IMAGE_TAG="${ROOFTEC_IMAGE_TAG:-$(state current)}"
  out=$(dc exec -T app node server/cli.js bootstrap --company "Rehearsal Roofing Co" --email owner@rehearsal.test --name "Rehearsal Owner") \
    || die "the bootstrap failed (is the stack up?)"
  printf '%s\n' "$out"
  token=$(printf '%s\n' "$out" | tail -n 1)
  say "open this on the phone to set the password (once, within 24 hours): https://$ip/set-password?token=$token"
}

cmd_backup() {
  for t in docker age age-keygen rclone flock sh; do
    command -v "$t" > /dev/null 2>&1 || die "the backup step needs '$t' on this computer (docker, age, rclone, flock and sh): install it, or leave the backup for the first deploy on AWS"
  done
  site > /dev/null
  export ROOFTEC_IMAGE_TAG="${ROOFTEC_IMAGE_TAG:-$(state current)}"
  root=$(pwd)
  case "$root" in
    *' '*) die "the repository path '$root' contains a space, and the backup scripts split paths on spaces: clone the repository into a folder without spaces in its path" ;;
  esac
  mkdir -p "$WORK/backups/local" "$WORK/backups/offsite" "$WORK/backups/photos-source"
  say "writing the merged compose file ($MERGED: it holds secrets and is git-ignored)"
  (umask 077; dc config > "$MERGED")
  if [ ! -f "$WORK/age-key.txt" ]; then
    say "making an age key pair in $WORK (rehearsal only)"
    (umask 077; age-keygen -o "$WORK/age-key.txt" 2> /dev/null)
  fi
  age-keygen -y "$WORK/age-key.txt" > "$WORK/backups/recipients.txt"
  export COMPOSE_FILE="$root/$MERGED"
  export BACKUP_ENV=/nonexistent
  export BACKUP_DIR="$root/$WORK/backups/local"
  export BACKUP_RECIPIENTS="$root/$WORK/backups/recipients.txt"
  export RCLONE_REMOTES="$root/$WORK/backups/offsite"
  export ROOFTEC_PHOTOS="$root/$WORK/backups/photos-source"
  export PHOTO_SOURCE="$root/$WORK/backups/photos-source"
  say "backup"
  sh ops/backup/backup.sh
  newest=""
  for f in "$BACKUP_DIR"/db/rooftec-*.sha256; do [ -f "$f" ] && newest="$f"; done
  [ -n "$newest" ] || die "the backup left no dump in $BACKUP_DIR/db"
  say "restore check on $(basename "$newest")"
  AGE_IDENTITY="$root/$WORK/age-key.txt" sh ops/backup/restore-check.sh "$newest"
}

cmd_rollback() {
  ip=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --ip) [ $# -ge 2 ] || die "--ip needs an address"; ip="$2"; shift 2 ;;
      *) die "unknown option $1" ;;
    esac
  done
  cur=$(state current)
  good=$(state good)
  previous=$(state previous)
  if [ -n "$cur" ] && [ "$cur" != "$good" ] && [ -n "$good" ]; then target="$good"; else target="$previous"; fi
  [ -n "$target" ] || die "there is no earlier image yet (state: current='$cur' good='$good' previous='$previous'): run \"up --tag NAME\" for a second tag first"
  valid_tag "$target" || die "the recorded tag '$target' is not usable"
  for repo in rooftec-app rooftec-db; do
    docker image inspect "$repo:$target" > /dev/null 2>&1 || die "the image $repo:$target is no longer here"
  done
  say "restarting the previous image, $target (no build)"
  # cmd_up works the LAN address out again (an --ip flag overrides) and rewrites SITE_ADDRESS and BETTER_AUTH_URL.
  cmd_up --no-build --tag "$target" --ip "$ip"
  # cmd_up recorded current=good=$target and moved the old good to previous; a rollback keeps what it left as previous.
  if [ "$cur" != "$good" ]; then left="$previous"; else left="$cur"; fi
  write_state "$target" "$target" "$left"
  say "running $target; previous image: ${left:-none}"
}

cmd_ca() {
  need_env
  export ROOFTEC_IMAGE_TAG="${ROOFTEC_IMAGE_TAG:-$(state current)}"
  mkdir -p "$WORK"
  dc cp caddy:/data/caddy/pki/authorities/local/root.crt "$WORK/rooftec-rehearsal-root.crt" || die "Caddy has no root certificate yet (is the stack up?)"
  say "Caddy's root certificate: $(pwd)/$WORK/rooftec-rehearsal-root.crt"
}

cmd_down() {
  tags="$(state current) $(state good) $(state previous)"
  if [ -f "$ENV_FILE" ]; then
    export ROOFTEC_IMAGE_TAG="${ROOFTEC_IMAGE_TAG:-$(state current)}"
    dc down -v --remove-orphans
    echo "removed: the rehearsal containers, network and volumes"
  else
    echo "no $ENV_FILE: no containers to stop"
  fi
  for t in $tags; do
    valid_tag "$t" || continue
    for repo in rooftec-app rooftec-db; do
      if docker image rm "$repo:$t" > /dev/null 2>&1; then echo "removed: image $repo:$t"; fi
    done
  done
  rm -rf "$WORK" "$ENV_FILE"
  echo "removed: $WORK and $ENV_FILE (secrets, state, merged compose file, backups, age key)"
}

cmd="${1:-help}"
[ $# -eq 0 ] || shift
case "$cmd" in
  up) cmd_up "$@" ;;
  check) cmd_check ;;
  seed) cmd_seed ;;
  backup) cmd_backup ;;
  rollback) cmd_rollback "$@" ;;
  ca) cmd_ca ;;
  down) cmd_down ;;
  help | -h | --help) usage ;;
  *) usage >&2; exit 2 ;;
esac
