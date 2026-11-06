#!/usr/bin/env bash
# Free Ampere A1 capacity is often sold out. This retries `terraform apply`
# until Oracle has room, rotating through availability domains.
#
#   ./scripts/apply-until-capacity.sh            # retry every 60s
#   RETRY_SECONDS=300 ./scripts/apply-until-capacity.sh
#
# Run it from infra/oracle after `terraform init`.
set -uo pipefail

RETRY_SECONDS="${RETRY_SECONDS:-60}"
MAX_ADS="${MAX_ADS:-3}"
TF="${TF:-terraform}"
attempt=0

while true; do
  attempt=$((attempt + 1))
  ad=$(( (attempt - 1) % MAX_ADS + 1 ))
  echo "=== Attempt $attempt (availability domain $ad) — $(date) ==="

  log=$(mktemp)
  "$TF" apply -auto-approve -input=false -var "availability_domain_number=$ad" 2>&1 | tee "$log"
  status=${PIPESTATUS[0]}

  if [ "$status" -eq 0 ]; then
    rm -f "$log"
    echo "Server created."
    "$TF" output
    exit 0
  fi

  if grep -qiE "out of (host )?capacity|TooManyRequests" "$log"; then
    rm -f "$log"
    echo "No capacity yet. Retrying in ${RETRY_SECONDS}s (Ctrl+C to stop)..."
    sleep "$RETRY_SECONDS"
    continue
  fi

  echo "terraform apply failed for a reason other than capacity — not retrying. See output above."
  rm -f "$log"
  exit "$status"
done
