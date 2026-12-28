#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

if ! command -v node >/dev/null 2>&1; then
  printf 'RohrRunner benötigt Node.js im PATH.\n' >&2
  exit 1
fi

exec node scripts/start.mjs
