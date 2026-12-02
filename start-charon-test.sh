#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
# Invoke bash explicitly so ZIP extraction does not need to preserve file mode.
exec bash ./start-cly.sh --charon-test "$@"
