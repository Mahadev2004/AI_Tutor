#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
if ! command -v node >/dev/null; then
  echo 'Install Node.js 24 or newer from https://nodejs.org/ and try again.'
  exit 1
fi
node -e 'if (Number(process.versions.node.split(".")[0]) < 24) { console.error("Cly requires Node.js 24 or newer."); process.exit(1); }'
if [ ! -f node_modules/ws/package.json ]; then npm ci --no-audit --no-fund; fi
if [ ! -f dist/index.html ]; then npm run build; fi
exec node server/index.mjs "$@"
