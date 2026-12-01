#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

if ! command -v node >/dev/null 2>&1 ||
   ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' ||
   ! command -v npm >/dev/null 2>&1; then
  printf '%s\n' 'LittleSlime Characters requires Node.js 22 or later with npm.' >&2
  printf '%s\n' 'Install Node.js, then run ./start.sh again.' >&2
  exit 1
fi

if [[ ! -x node_modules/.bin/remix || ! -f node_modules/.package-lock.json ||
      package-lock.json -nt node_modules/.package-lock.json ]]; then
  printf '%s\n' 'Installing dependencies…'
  npm ci --include=dev
fi

printf '%s\n' 'Building LittleSlime Characters…'
npm run build

printf '%s\n' 'Starting LittleSlime Characters. Press Ctrl+C to stop.'
exec npm start
