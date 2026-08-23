# AI Field Notes

AI Field Notes is a public GitHub Pages reader for a private daily digest of
first-party insights from a fixed roster of people working across AI. The
research and synthesis passes both use `gpt-5.6-luna` by default.

## Privacy boundary

```text
local cron
  -> Codex/Luna researches the fixed roster
  -> validates a structured daily JSON digest
  -> commits it to private page-apps/ai-kol-insights-data

public page-apps/ai-kol-insights Pages shell
  -> asks the owner for a fine-grained PAT at runtime
  -> verifies read access to the fixed private repository
  -> fetches and validates index/digest JSON in the browser
```

The public Pages artifact contains the reader, roster, prompts and schemas. It
does not contain generated digest titles, summaries, archive entries, source
URLs or a PAT. The browser cannot choose another repository. Model-generated
text is rendered as text, not injected HTML.

The reader is an installable PWA with a maskable icon and an offline public
shell. Its service worker caches only same-origin static assets; GitHub API
requests, PAT headers and private digest responses are deliberately excluded.

## Initial roster

The 15-person starter roster is deliberately editable rather than presented as
a universal ranking. It covers technical research, applied engineering,
education, adoption, policy and critical evaluation:

- Andrej Karpathy, Simon Willison, Ethan Mollick, Chip Huyen and Lilian Weng
- Nathan Lambert, Sebastian Raschka, Eugene Yan, Hamel Husain and swyx
- Jack Clark, Arvind Narayanan, François Chollet, Jeremy Howard and Andrew Ng

Each person's verified primary profile URLs and editorial lens live in
[`config/kols.json`](config/kols.json). Change that file to add, remove or
rebalance sources; the generator never discovers arbitrary people on its own.

## Local reader

Requires Node.js 20+ and pnpm 10.

```sh
pnpm install
pnpm dev
pnpm check
```

The deployed reader accepts either an app-specific PAT or an explicitly
approved Page Apps shared PAT. The narrow credential is a fine-grained,
expiring token limited to `page-apps/ai-kol-insights-data` with
**Contents: read**. Session storage is the default.

## Private data checkout

Create the separate repository as private, clone it alongside this one, and
copy `.env.example` to `.env`:

```dotenv
AI_KOL_DATA_REPO=/absolute/path/to/ai-kol-insights-data
AI_KOL_TIMEZONE=Australia/Sydney
AI_KOL_RUN_TIME=07:00
AI_KOL_MODEL=gpt-5.6-luna
AI_KOL_CODEX_TIMEOUT_MS=1200000
```

The generator refuses to write when `AI_KOL_DATA_REPO` is relative, inside the
public project, or already contains a digest for the requested date.
Each Codex pass has a configurable 30-minute ceiling so the full-roster
research pass has time to verify primary sources without waiting indefinitely.

## Generate and publish

```sh
# Research and write one edition. Every Codex pass uses Luna by default.
pnpm generate:daily -- --date=YYYY-MM-DD

# Validate, commit the digest, research audit artifact and index, then rebase and push.
pnpm publish:daily -- --date=YYYY-MM-DD

# Run both for today's configured timezone.
pnpm run:daily
```

For a deterministic, offline pipeline check, use the checked-in synthetic
fixture. This does not call Codex:

```sh
pnpm generate:daily -- --date=2026-01-02 --fixture=fixtures/demo-input.json --dry-run
```

The research pass accepts only named-roster signals with explicit timestamps
inside the exact rolling 24-hour window and a primary HTTPS source. The
synthesis pass receives one aggregated, validated signal group per active KOL
and must account for every signal in that group. Missing people are recorded as
silent in the research coverage report; the pipeline never pads the edition
with older posts. Each run also saves the exact research prompt and raw
structured response to `data/research/YYYY-MM-DD.json` in the private data
repository.

## Daily cron

At 07:00 on a host configured to run local jobs, add:

```cron
0 7 * * * /absolute/path/to/ai-kol-insights/scripts/run-daily.sh >> /tmp/ai-kol-insights.log 2>&1
```

Codex must already be authenticated for that host account, both checkouts must
exist, and the private checkout's Git remote must be able to push. The Pages
deployment workflow builds only the public reader and has no research or
private-repository credential.

## GitHub setup

1. Create public `page-apps/ai-kol-insights` and private
   `page-apps/ai-kol-insights-data` repositories.
2. Push this project to the public repository and enable **Settings → Pages →
   GitHub Actions**.
3. Push the private data project to the private repository. Do not enable Pages
   there.
4. Create or update the browser's fine-grained PAT to select the private data
   repository. No Actions, administration or public-repository write permission
   is required by the reader.
