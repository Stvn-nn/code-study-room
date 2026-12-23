#!/usr/bin/env bash
# Create .venv for the tests, with the pinned packages that make sample documents. The app itself does not use it. Pass a Python 3.12 path to override.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [ -n "${1:-}" ]; then "$1" -m venv .venv
elif command -v py >/dev/null 2>&1; then py -3.12 -m venv .venv
else python3.12 -m venv .venv; fi
PY=.venv/bin/python; [ -x "$PY" ] || PY=.venv/Scripts/python.exe
"$PY" -m pip install --disable-pip-version-check -r server/requirements.txt
"$PY" --version
