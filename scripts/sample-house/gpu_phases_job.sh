#!/bin/bash
# Render the BEFORE / DURING / AFTER replacement photos of the eleven cul-de-sac homes other than lot 7 on a rented GPU box,
# headless and idempotent. Synthetic homes only: no real address, no real photo, no secret.
#
# Needs only bash, git, python3, network and an NVIDIA GPU. Everything lives under $W (default /workspace/rooftec-phases):
#   code/rooftec        carson14dy/RooftecDraft1 at $ROOFTEC_SHA (a full commit id: the run is pinned, never a branch)
#   code/blender-suite  carson14dy/blender-suite at $SUITE_COMMIT (read-only, used unchanged as a library)
#   venv/               Python 3.13 with bpy 5.3.0, numpy, shapely and pillow at pinned versions (made with uv)
#   out/render/         lot-NN/{before,during,after}/*.jpg, lot-NN/manifest.json and manifest.json
#   out/results.zip     the zip of out/render
#   logs/status         one line per stage and per image (elapsed seconds; images done of total);  logs/DONE or logs/FAIL
#
# Start (the script is fetched at the same commit it pins):
#   SHA=<40-hex commit>; curl -fsSL https://raw.githubusercontent.com/carson14dy/RooftecDraft1/$SHA/scripts/sample-house/gpu_phases_job.sh | ROOFTEC_SHA=$SHA bash
# Options (environment): SUITE_COMMIT, W, LOTS (comma-separated; default all eleven), LONG_SIDE (1200), SAMPLES (128),
#   DEVICE (gpu|cpu|auto; default gpu), PUT_RESULTS (optional pre-signed URL: the zip is PUT there),
#   SMOKE=1 (all eleven homes, every shot, 160 px, 2 samples, CPU: an end-to-end check of the whole job).
#
# The whole job is one function, called on the last line: piped into bash, it is read completely before anything runs.
set -uo pipefail

main() {
  ROOFTEC_SHA=${ROOFTEC_SHA:-}
  SUITE_COMMIT=${SUITE_COMMIT:-ac02c0b0daa8698e44712b9004dada4b8224325b}
  W=${W:-/workspace/rooftec-phases}
  mkdir -p "$W/logs" "$W/code" "$W/out"
  rm -f "$W/logs/DONE" "$W/logs/FAIL"
  STATUS=$W/logs/status
  LOG=$W/logs/job.log
  T0=$(date +%s)
  APT="-o DPkg::Lock::Timeout=300"

  [[ "$ROOFTEC_SHA" =~ ^[0-9a-f]{40}$ ]] || fail "set ROOFTEC_SHA to the full 40-character commit id to render (see the Start line)"
  if [ "${SMOKE:-0}" = "1" ]; then
    LONG_SIDE=${LONG_SIDE:-160}; SAMPLES=${SAMPLES:-2}; DEVICE=${DEVICE:-cpu}
  else
    LONG_SIDE=${LONG_SIDE:-1200}; SAMPLES=${SAMPLES:-128}; DEVICE=${DEVICE:-gpu}
  fi
  LOTS=${LOTS:-}
  st "start: rooftec $ROOFTEC_SHA, blender-suite $SUITE_COMMIT, lots ${LOTS:-all eleven}, ${LONG_SIDE} px, ${SAMPLES} samples, device $DEVICE"
  GPU=$(nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader 2>/dev/null | head -1)
  st "box: ${GPU:-no nvidia-smi} | cpus $(nproc) | $(python3 --version 2>&1)"
  if [ "$DEVICE" = "gpu" ] && [ -z "$GPU" ]; then fail "DEVICE=gpu but nvidia-smi finds no GPU; stopping before anything is installed"; fi

  # 1. The code: both repositories, each at its pinned commit.
  fetch_at "$W/code/rooftec" https://github.com/carson14dy/RooftecDraft1 "$ROOFTEC_SHA" || fail "could not check out RooftecDraft1 at $ROOFTEC_SHA"
  st "rooftec at $ROOFTEC_SHA"
  fetch_at "$W/code/blender-suite" https://github.com/carson14dy/blender-suite "$SUITE_COMMIT" || fail "could not check out blender-suite at $SUITE_COMMIT"
  st "blender-suite at $SUITE_COMMIT"

  # 2. Python 3.13 with bpy 5.3.0 (uv, as virtual-homes/gpu/bench_higgsfield.sh does), and bpy's system libraries.
  export PATH=$HOME/.local/bin:$PATH
  command -v uv >/dev/null || { python3 -m pip install -q uv >>"$LOG" 2>&1 </dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh >>"$LOG" 2>&1; }
  export PATH=$HOME/.local/bin:$PATH
  command -v uv >/dev/null || fail "uv did not install"
  if [ ! -x "$W/venv/bin/python" ] || ! "$W/venv/bin/python" -c "import bpy, numpy, shapely, PIL" >>"$LOG" 2>&1; then
    uv venv -q --clear -p 3.13 "$W/venv" >>"$LOG" 2>&1 </dev/null \
      && uv pip install -q -p "$W/venv/bin/python" bpy==5.3.0 numpy==2.5.5 shapely==2.2.0 pillow==13.0.0 >>"$LOG" 2>&1 </dev/null \
      || fail "the Python 3.13 venv with bpy did not install"
  fi
  if ! "$W/venv/bin/python" -c "import bpy" >>"$LOG" 2>&1; then
    st "installing system libraries for bpy"
    (apt-get $APT update -qq && DEBIAN_FRONTEND=noninteractive apt-get $APT install -y -qq libxrender1 libxxf86vm1 libxfixes3 libxi6 \
      libxkbcommon0 libsm6 libgl1 libegl1 libglib2.0-0 libx11-6 libxext6) >>"$LOG" 2>&1 </dev/null
  fi
  "$W/venv/bin/python" -c "import bpy; print('bpy', bpy.app.version_string)" >>"$LOG" 2>&1 || fail "bpy does not import"
  st "bpy $("$W/venv/bin/python" -c 'import bpy; print(bpy.app.version_string)' 2>/dev/null) ready"

  # 3. Render (the driver first checks every home's measurements against the committed fixtures, then appends k/N lines).
  rm -rf "$W/out/render"
  ( cd "$W/code/rooftec" && "$W/venv/bin/python" scripts/sample-house/culdesac_phases.py --suite "$W/code/blender-suite" \
      --out "$W/out/render" --long-side "$LONG_SIDE" --samples "$SAMPLES" --device "$DEVICE" ${LOTS:+--lots "$LOTS"} \
      --status "$STATUS" ) >>"$LOG" 2>&1 </dev/null || fail "render stopped (see logs/job.log)"
  N=$(find "$W/out/render" -name '*.jpg' | wc -l)
  WANT=$("$W/venv/bin/python" -c "import json, sys; print(sum(l['photos'] for l in json.load(open(sys.argv[1]))['lots']))" \
    "$W/out/render/manifest.json" 2>>"$LOG")
  [ "$N" -gt 0 ] && [ "$N" = "${WANT:-x}" ] || fail "rendered $N images but the manifests list ${WANT:-none}"
  st "rendered $N images, as the manifests list"

  # 4. Zip (Python's zipfile: no zip binary needed) and, when asked, upload.
  rm -f "$W/out/results.zip"
  "$W/venv/bin/python" - "$W/out/render" "$W/out/results.zip" <<'PY' >>"$LOG" 2>&1 || fail "zip failed"
import os, sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dst, "w", zipfile.ZIP_STORED) as z:  # JPEGs do not deflate
    for root, _, files in os.walk(src):
        for f in sorted(files):
            if f.endswith((".jpg", ".json")):
                p = os.path.join(root, f)
                z.write(p, os.path.relpath(p, src))
PY
  st "zipped $(du -h "$W/out/results.zip" | cut -f1) to out/results.zip"
  if [ -n "${PUT_RESULTS:-}" ]; then
    curl -fsS -X PUT --upload-file "$W/out/results.zip" "$PUT_RESULTS" >>"$LOG" 2>&1 </dev/null || fail "upload to PUT_RESULTS failed"
    st "uploaded results.zip"
  fi
  st "DONE"
  echo "$N images" > "$W/logs/DONE"
}

st() { echo "[$(( $(date +%s) - T0 ))s] $*" | tee -a "$STATUS"; }
fail() { st "FAIL: $*"; echo "$*" > "$W/logs/FAIL"; exit 1; }
fetch_at() {  # fetch_at DIR URL COMMIT
  local dir=$1 url=$2 ref=$3
  if [ ! -d "$dir/.git" ]; then git init -q "$dir" && git -C "$dir" remote add origin "$url"; fi
  GIT_LFS_SKIP_SMUDGE=1 git -C "$dir" fetch -q --depth 1 origin "$ref" >>"$LOG" 2>&1 </dev/null || return 1
  git -C "$dir" checkout -q --force FETCH_HEAD >>"$LOG" 2>&1 </dev/null
  [ "$(git -C "$dir" rev-parse HEAD)" = "$ref" ]
}

main "$@"
