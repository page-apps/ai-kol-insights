#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$project_root"
if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

run_date="$(node -e 'process.stdout.write(new Intl.DateTimeFormat("en-CA", { timeZone: process.env.AI_KOL_TIMEZONE || "Australia/Sydney" }).format(new Date()))')"
[[ "$run_date" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || { echo "Could not calculate the daily run date." >&2; exit 1; }

pnpm generate:daily -- --date="$run_date"
pnpm publish:daily -- --date="$run_date"
