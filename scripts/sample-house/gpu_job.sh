#!/bin/bash
# Render the synthetic Missoula cul-de-sac photo set on a rented GPU box, headless and idempotent.
# Synthetic homes only: no real address, no real photo, no secret. Carson's reference picture is not used anywhere.
#
# Needs only bash, git, python3, network and an NVIDIA GPU. Everything lives under $W (default /workspace/rooftec-sample):
#   code/rooftec        carson14dy/RooftecDraft1 at $BRANCH
#   code/blender-suite  carson14dy/blender-suite at $SUITE_COMMIT (read-only, used unchanged as a library)
#   venv/               Python 3.13 with bpy==5.3.0, numpy, shapely, pillow (made with uv, as blender-suite's bench does)
#   out/render/         the images and manifest.json;  out/results.zip  the zip of out/render
#   logs/status         one line per stage (elapsed seconds; images done of total);  logs/DONE or logs/FAIL at the end
#
# Start:   bash gpu_job.sh                      (or: curl -fsSL <raw url of this file> | bash)
# Options (environment): BRANCH, SUITE_COMMIT, W, PUT_RESULTS (a pre-signed URL: the zip is PUT there when set),
#   SMOKE=1 (2 homes, 320 px, 8 samples, CPU: a quick end-to-end check; with LOTS= empty, all twelve homes), LOTS, LONG_SIDE,
#   SAMPLES, DEVICE (gpu|cpu|auto).
set -uo pipefail
BRANCH=${BRANCH:-claude/sample1-culdesac-photos}
SUITE_COMMIT=${SUITE_COMMIT:-ac02c0b0daa8698e44712b9004dada4b8224325b}
W=${W:-/workspace/rooftec-sample}
mkdir -p "$W/logs" "$W/code" "$W/out"
rm -f "$W/logs/DONE" "$W/logs/FAIL"
STATUS=$W/logs/status
LOG=$W/logs/job.log
T0=$(date +%s)
st() { echo "[$(( $(date +%s) - T0 ))s] $*" | tee -a "$STATUS"; }
fail() { st "FAIL: $*"; echo "$*" > "$W/logs/FAIL"; exit 1; }
APT="-o DPkg::Lock::Timeout=300"

if [ "${SMOKE:-0}" = "1" ]; then
  LOTS=${LOTS-1,7}; LONG_SIDE=${LONG_SIDE:-320}; SAMPLES=${SAMPLES:-8}; DEVICE=${DEVICE:-cpu}  # LOTS= (empty): all twelve
else
  LOTS=${LOTS:-}; LONG_SIDE=${LONG_SIDE:-1600}; SAMPLES=${SAMPLES:-128}; DEVICE=${DEVICE:-gpu}
fi
st "start: branch $BRANCH, blender-suite $SUITE_COMMIT, lots ${LOTS:-all}, ${LONG_SIDE} px, ${SAMPLES} samples, device $DEVICE"
st "box: $( (nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader 2>/dev/null || echo 'no nvidia-smi') | head -1) | cpus $(nproc) | $(python3 --version 2>&1)"

# 1. The code: both repositories, at the named branch and the pinned commit.
fetch_at() {  # fetch_at DIR URL REF
  local dir=$1 url=$2 ref=$3
  if [ ! -d "$dir/.git" ]; then git init -q "$dir" && git -C "$dir" remote add origin "$url"; fi
  GIT_LFS_SKIP_SMUDGE=1 git -C "$dir" fetch -q --depth 1 origin "$ref" >>"$LOG" 2>&1 || return 1
  git -C "$dir" checkout -q --force FETCH_HEAD >>"$LOG" 2>&1
}
fetch_at "$W/code/rooftec" https://github.com/carson14dy/RooftecDraft1 "$BRANCH" || fail "could not fetch RooftecDraft1 $BRANCH"
st "rooftec at $(git -C "$W/code/rooftec" rev-parse --short HEAD)"
fetch_at "$W/code/blender-suite" https://github.com/carson14dy/blender-suite "$SUITE_COMMIT" || fail "could not fetch blender-suite $SUITE_COMMIT"
[ "$(git -C "$W/code/blender-suite" rev-parse HEAD)" = "$SUITE_COMMIT" ] || fail "blender-suite is not at $SUITE_COMMIT"
st "blender-suite at $SUITE_COMMIT"

# 2. Python 3.13 with bpy 5.3.0 (uv, as virtual-homes/gpu/bench_higgsfield.sh does), and bpy's system libraries.
export PATH=$HOME/.local/bin:$PATH
command -v uv >/dev/null || { python3 -m pip install -q uv >>"$LOG" 2>&1 || curl -LsSf https://astral.sh/uv/install.sh | sh >>"$LOG" 2>&1; }
export PATH=$HOME/.local/bin:$PATH
command -v uv >/dev/null || fail "uv did not install"
if [ ! -x "$W/venv/bin/python" ] || ! "$W/venv/bin/python" -c "import numpy, shapely, PIL" >>"$LOG" 2>&1; then
  uv venv -q -p 3.13 "$W/venv" >>"$LOG" 2>&1 && uv pip install -q -p "$W/venv/bin/python" bpy==5.3.0 numpy shapely pillow >>"$LOG" 2>&1 \
    || fail "the Python 3.13 venv with bpy did not install"
fi
if ! "$W/venv/bin/python" -c "import bpy" >>"$LOG" 2>&1; then
  st "installing system libraries for bpy"
  (apt-get $APT update -qq && DEBIAN_FRONTEND=noninteractive apt-get $APT install -y -qq libxrender1 libxxf86vm1 libxfixes3 libxi6 \
    libxkbcommon0 libsm6 libgl1 libegl1 libglib2.0-0 libx11-6 libxext6) >>"$LOG" 2>&1
fi
"$W/venv/bin/python" -c "import bpy; print('bpy', bpy.app.version_string)" >>"$LOG" 2>&1 || fail "bpy does not import"
st "bpy $("$W/venv/bin/python" -c 'import bpy; print(bpy.app.version_string)' 2>/dev/null) ready"

# 3. Render: the cul-de-sac views, each home's front, and each home's rig photo set (the driver appends k/N lines to logs/status).
rm -rf "$W/out/render"
( cd "$W/code/rooftec" && "$W/venv/bin/python" scripts/sample-house/culdesac_photos.py --suite "$W/code/blender-suite" \
    --out "$W/out/render" --long-side "$LONG_SIDE" --samples "$SAMPLES" --device "$DEVICE" ${LOTS:+--lots "$LOTS"} \
    --status "$STATUS" ) >>"$LOG" 2>&1 || fail "render stopped (see logs/job.log)"
N=$(find "$W/out/render" -name '*.jpg' | wc -l)
st "rendered $N images"

# 4. Zip (Python's zipfile: no zip binary needed) and, when asked, upload.
rm -f "$W/out/results.zip"
"$W/venv/bin/python" - "$W/out/render" "$W/out/results.zip" <<'PY' >>"$LOG" 2>&1 || fail "zip failed"
import os, sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk(src):
        for f in sorted(files):
            if f.endswith((".jpg", ".json")) and f != "house.glb":
                p = os.path.join(root, f)
                z.write(p, os.path.relpath(p, src))
PY
st "zipped $(du -h "$W/out/results.zip" | cut -f1) to out/results.zip"
if [ -n "${PUT_RESULTS:-}" ]; then
  curl -fsS -X PUT --upload-file "$W/out/results.zip" "$PUT_RESULTS" >>"$LOG" 2>&1 || fail "upload to PUT_RESULTS failed"
  st "uploaded results.zip"
fi
st "DONE"
echo "$N images" > "$W/logs/DONE"
