#!/usr/bin/env bash
# Full verification, or one scope: foundation, core, backend or features.
# Independent stages run side by side. Every stage always runs, and any failure fails the script.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

SCOPE=full
while [ $# -gt 0 ]; do
  case "$1" in
    --scope) [ $# -ge 2 ] || { echo "--scope needs a value" >&2; exit 2; }; SCOPE="$2"; shift 2 ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done
case "$SCOPE" in full|foundation|core|backend|features) ;; *) echo "Unknown scope: $SCOPE" >&2; exit 2 ;; esac

LOGS=".verify/logs-$SCOPE"
mkdir -p "$LOGS"
FAILED=0; NAMES=(); PIDS=()
stage() {
  local name="$1"; shift
  NAMES+=("$name")
  ( SECONDS=0; "$@"; code=$?; echo "[${SECONDS}s, exit $code]"; exit $code ) >"$LOGS/$name.log" 2>&1 &
  PIDS+=($!)
}
finish() {
  local i
  for i in "${!PIDS[@]}"; do
    if wait "${PIDS[$i]}"; then echo "PASS ${NAMES[$i]} $(tail -1 "$LOGS/${NAMES[$i]}.log")"
    else FAILED=1; echo "FAIL ${NAMES[$i]}"; tail -60 "$LOGS/${NAMES[$i]}.log"; fi
  done
  NAMES=(); PIDS=()
}
build() { CSR_SCOPE="$1" CSR_OUT_DIR="../$2" npx vite build --config client/vite.config.js; }
kit_node() { ( cd study-kit && node --test tests/*.test.cjs ); }
kit_python() { ( cd study-kit && "$STUDY_PYTHON" -m unittest discover -s tests -v ); }

STUDY_PYTHON="$(node scripts/python.mjs)" || exit 1
export STUDY_PYTHON PYTHONDONTWRITEBYTECODE=1
echo "Scope: $SCOPE"
[ "$SCOPE" = full ] || echo "This is a scoped check. Sibling modules may be fixtures from tests/fixtures/modules."

stage lint npm run -s lint
stage units npm run -s units:check
case "$SCOPE" in
  full)
    stage tests npm test
    stage build build full client/dist
    stage server node scripts/verify/start-server.mjs
    stage kit-node kit_node
    stage kit-python kit_python
    finish
    # The browser suite needs the finished build, so it runs after the parallel stages.
    if [ "$FAILED" -eq 0 ]; then stage e2e npx playwright test; finish
    else echo "FAIL e2e: not started because an earlier stage failed"; fi
    ;;
  foundation)
    stage tests node scripts/verify/run-tests.mjs foundation
    stage build build foundation .verify/build-foundation
    stage kit-node kit_node
    stage kit-python kit_python
    finish ;;
  backend)
    stage tests node scripts/verify/run-tests.mjs backend
    stage server node scripts/verify/start-server.mjs
    finish ;;
  *)
    stage tests node scripts/verify/run-tests.mjs "$SCOPE"
    stage build build "$SCOPE" ".verify/build-$SCOPE"
    finish ;;
esac

if [ "$FAILED" -ne 0 ]; then echo "Verification failed: $SCOPE"; exit 1; fi
echo "Verification passed: $SCOPE"
