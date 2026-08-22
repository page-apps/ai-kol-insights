#!/usr/bin/env bash
set -euo pipefail
project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$project_root"
if [[ -f .env ]]; then set -a; source .env; set +a; fi
repo="${AI_KOL_DATA_REPO:-}"
[[ -n "$repo" && "$repo" = /* ]] || { echo "Set AI_KOL_DATA_REPO to an absolute private data repository path." >&2; exit 1; }
repo="$(cd "$repo" && pwd -P)"
date=""
for arg in "$@"; do case "$arg" in --date=*) date="${arg#--date=}";; esac; done
[[ "$date" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || { echo "Use --date=YYYY-MM-DD." >&2; exit 1; }
digest="data/digests/$date.json"
research="data/research/$date.json"
[[ -f "$repo/$digest" && -f "$repo/$research" && -f "$repo/data/index.json" ]] || { echo "Digest, research artifact or index is missing." >&2; exit 1; }
[[ -f "$repo/scripts/validate-data.mjs" ]] || { echo "Private repository is missing scripts/validate-data.mjs." >&2; exit 1; }
node "$repo/scripts/validate-data.mjs"
node - "$repo/data/index.json" "$date" <<'NODE'
const fs = require("node:fs");
const [path, date] = process.argv.slice(2);
const index = JSON.parse(fs.readFileSync(path, "utf8"));
if (index.schema !== "ai-kol-insights/index/v1" || !index.digests?.some((item) => item.date === date && item.path === `data/digests/${date}.json`)) throw new Error("Index does not reference the requested digest.");
NODE
cd "$repo"
git add -- "$digest" "$research" data/index.json
mapfile -t staged < <(git diff --cached --name-only)
[[ "${#staged[@]}" -eq 3 ]] || { echo "Refusing to commit anything except $digest, $research and data/index.json." >&2; exit 1; }
for path in "${staged[@]}"; do [[ "$path" == "$digest" || "$path" == "$research" || "$path" == "data/index.json" ]] || { echo "Unexpected staged path: $path" >&2; exit 1; }; done
git commit --only -m "Add AI KOL digest: $date" -- "$digest" "$research" data/index.json
git pull --rebase --autostash
git push
echo "Published AI KOL digest $date."
