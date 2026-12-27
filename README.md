---
title: Eval Cards
emoji: 📋
colorFrom: blue
colorTo: indigo
sdk: docker
pinned: false
app_port: 3000
short_description: Standardized evaluation cards for AI models and benchmarks
tags:
  - evaluation
  - benchmarks
  - ai-safety
  - visualization
---

# Eval Cards

> **We're hiring!** EvalEval Coalition is hiring a full-time, globally remote **Research Software Engineer (Core Maintainer)** ($75k-$95k USD/yr, multi-year grant-funded) to own our core repos, automate handling 100+ PRs/mo, and co-author Evaluation Cards and Every Eval Ever papers. We are also hiring a full-time **Program Manager** ($65k-$85k USD/yr). First review batch is **January 11, 2027** (rolling after). Details & form: [evalevalai.com/jobs](https://evalevalai.com/jobs/)


Eval Cards (<https://eval.cards>) is a Next.js site for browsing published AI evaluation results by model, benchmark, developer and evaluator. It does not author evaluation data. It reads snapshots that an upstream pipeline publishes to the Hugging Face dataset [`evaleval/card_backend`](https://huggingface.co/datasets/evaleval/card_backend), and it is served from the Hugging Face Space [`evaleval/general-eval-card`](https://huggingface.co/spaces/evaleval/general-eval-card).

## How data flows

1. **Snapshot.** Each snapshot is a directory `warehouse/<ISO-timestamp>/` on the dataset. It holds parquet views (`models_view`, `evals_view`, `eval_results_view`; optionally `merged_evals_view`, `collection_trajectories` and the `comparison_*` tables) and JSON sidecars (`manifest.json`, `headline.json`, `hierarchy.json`, `peer-ranks.json`, `benchmark_index.json`, `organizations.json`, `collections.json`, `snapshot_meta.json` and others). `SNAPSHOT_URL` points at one snapshot directory. `node scripts/resolve-latest-snapshot.mjs` prints the URL of the newest one.
2. **Build.** `pnpm build` runs `scripts/cache-hf-data.mjs` (does nothing when `DATA_BACKEND=v2`), then `scripts/build-eval-matrices.mjs`, which reads `eval_results_view` from `SNAPSHOT_URL` and writes `data/eval-matrices.json` (gitignored), then `next build`, which prerenders pages against the same snapshot. If `data/eval-matrices.json` is missing at runtime, `lib/view-data.ts` computes the matrices live instead.
3. **Runtime.** `lib/duckdb.ts` opens one in-process DuckDB connection, loads the parquet files into in-memory tables (downloading remote files first) and drops rows listed in `EXCLUDED_SOURCES` and `EXCLUDED_BENCHMARKS` (`lib/excluded-sources.ts`). `lib/sidecars.ts` reads the JSON sidecars and keeps remote ones in a disk cache.
4. **Entry points.** Pages and API routes read through `lib/data-backend.ts`, which delegates to `lib/view-data.ts` (SQL and shaping) and `lib/sidecars.ts`. `lib/hf-data.ts` holds a few fetchers that go to the snapshot when `DATA_BACKEND=v2` and to the legacy JSON dataset otherwise. `lib/comparison-table.ts` serves comparison slices. `middleware.ts` 301-redirects old model URLs using the generated `lib/model-url-redirects.ts`.

**What is computed where.** Benchmark and model entity data, and data operations such as categories, saturation and the benchmark hierarchy, are produced upstream (`evaleval/eval-entity-registry` and `evaleval/eval_cards_backend_pipeline`) and read here as published. The frontend does not infer categories or compute saturation. It does do display-layer work on top of the snapshot: grouping model variants and multi-subtask suites, folding benchmark versions, merging per-source readings into one leaderboard row, ranking and some SQL aggregation. See `AGENTS.md` for the rules that govern this.

## Running locally

Use pnpm (the version is pinned in `package.json` under `packageManager`) and Node 24, which CI and the Docker image use.

```bash
pnpm install
```

Run the dev server against a snapshot. Download a snapshot directory from the dataset and point at it with a `file://` URL, or use an HF resolve URL directly:

```bash
DATA_BACKEND=v2 SNAPSHOT_URL=file:///abs/path/to/warehouse/<snapshot_id> pnpm dev
DATA_BACKEND=v2 SNAPSHOT_URL="$(node scripts/resolve-latest-snapshot.mjs)" pnpm dev
```

`SNAPSHOT_URL` must be a `file://` URL or an `https://huggingface.co/datasets/.../resolve/<rev>/warehouse/<snapshot_id>` URL. A bare filesystem path works for the parquet reads but breaks the sidecar reads, so `/api/eval-hierarchy`, `/api/backend-manifest` and the pages that use them fail.

Build and run a production server (both steps need the same two variables):

```bash
export DATA_BACKEND=v2 SNAPSHOT_URL=<file:// or HF resolve URL>
pnpm build
pnpm start
node scripts/warm-startup-cache.mjs http://127.0.0.1:3000   # optional: pre-hit the heavy endpoints
```

`next dev` compiles each route on first request, so use `pnpm build && pnpm start` when measuring speed.

## Environment variables

| Variable | Read in | Default | Purpose |
| --- | --- | --- | --- |
| `SNAPSHOT_URL` | `lib/duckdb.ts`, `lib/sidecars.ts`, `scripts/build-eval-matrices.mjs`, `scripts/generate-model-redirects.ts` | none; data reads throw if unset (the Docker image sets it, see Deploy) | Snapshot directory to read. |
| `DATA_BACKEND` | `lib/hf-data.ts`, `scripts/cache-hf-data.mjs` | unset (legacy JSON); `v2` in the Docker image | Set to `v2` (alias `stage-j`). It switches the `lib/hf-data.ts` fetchers (manifest, headline, hierarchy, comparison slices, peer ranks, benchmark metadata) from the legacy JSON dataset to the snapshot, and makes `cache-hf-data.mjs` a no-op. It does not affect `lib/data-backend.ts`, which always reads the snapshot. |
| `EXCLUDED_SOURCES` | `lib/excluded-sources.ts` | `benchpress` | Comma-separated source `composite_slug`s dropped at load. Empty string drops none. |
| `EXCLUDED_BENCHMARKS` | `lib/excluded-sources.ts` | three internal non-benchmark evaluations (listed in the file) | Comma-separated benchmark ids dropped at load. |
| `SIDECAR_CACHE_DIR` | `lib/sidecars.ts` | `/data/sidecars` if `/data` is writable, else `<tmpdir>/eval-card-sidecars` | Disk cache for sidecars. |
| `SIDECAR_CACHE_REFRESH_SECONDS` (or `SIDECAR_CACHE_TTL_SECONDS`) | `lib/sidecars.ts` | `86400` | Age after which a cached sidecar is refreshed in the background. |
| `SIDECAR_CACHE_PURGE` | `lib/sidecars.ts` | off | `1` empties the sidecar disk cache when the server process starts. |
| `SIDECAR_BUILD_ID` | `lib/sidecars.ts` | `.next/BUILD_ID`, else `dev` | Build marker; the sidecar cache is purged when it changes. |
| `NEXT_PUBLIC_SITE_URL` | `app/api/og/_shared.ts` | request origin | Origin used for the logo in OpenGraph images. |
| `NEXT_PUBLIC_EMBED_SITE_URL` | `components/embed-button.tsx` | `https://evaleval-general-eval-card.hf.space` | Origin of generated embed iframes. Inlined at build time. |
| `survey_key` (lowercase) | `app/api/survey-submit/route.ts` | none; the route returns 500 | Token the survey submission route uses. |
| `STARTUP_WARMUP`, `STARTUP_WARMUP_TIMEOUT_MS` | `scripts/warm-startup-cache.mjs` | on, `120000` | `STARTUP_WARMUP=0` skips the warm-up the Docker entrypoint runs; the timeout is per request, in ms. |
| `CARD_BACKEND_REPO`, `SNAPSHOT_BRANCH` | `scripts/resolve-latest-snapshot.mjs` | `evaleval/card_backend`, `main` | Where to look for the newest snapshot. |
| `DEBUG_DUCKDB_SQL` | `lib/view-data.ts` | off | `1` logs `eval_results_view` queries. |
| `PORT` | Docker entrypoint, `playwright.config.ts` | `3000` (Docker), `3211` (Playwright) | Server port. |

Legacy: `HF_DATA_OFFLINE`, `HF_DATA_LOCAL_DIR`, `HF_DATA_CACHE_TTL_MS`, `HF_MANIFEST_CACHE_TTL_MS`, `HF_DATASET_REPO` and `HF_TOKEN` only affect the legacy JSON path in `lib/hf-data.ts` and `scripts/cache-hf-data.mjs`. That path is used when `DATA_BACKEND` is not `v2`, and always by `/api/eval-detail` and `/api/eval-row-config`, which have no snapshot implementation. The Docker image sets `HF_DATA_OFFLINE=1` with an empty local cache, so those two routes return no data there.

## Testing

```bash
pnpm vitest --run                          # the unit suite, as CI runs it
pnpm vitest --run tests/<file>.test.ts     # one file
pnpm test                                  # vitest in watch mode
```

The parquet fixtures under `tests/fixtures/` are Git LFS objects. In a clone without `git lfs pull` they are pointer files and the tests that load them fail with "No magic bytes found". Screenshots and org logos under `public/` are LFS objects too.

`next build` is configured to ignore type errors (`next.config.mjs`), so run `pnpm exec tsc --noEmit` separately (CI runs it alongside `vitest` and `scripts/check_code_hygiene.py`).

### Snapshot checks

Two opt-in checks run against a real snapshot. Both self-skip when `SNAPSHOT_URL` is unset.

```bash
export SNAPSHOT_URL=<file:// or HF resolve URL>
pnpm test:integrity   # tests/redirect-integrity.test.ts
pnpm test:e2e         # Playwright specs in tests/e2e/
```

- `test:integrity` needs no server. It checks `lib/model-url-redirects.ts` against `models_view` (no self-redirects, chains or loops; every target is a live route; no live id is a redirect key; keys of an earlier map in `tests/fixtures/model-url-redirect-keys-main-7fb016b.txt` still reach a page; each `raw_model_id` belongs to one model) and checks that every collection in the views has an entry in `collections.json`. CI runs it against the latest snapshot as a non-blocking job.
- `test:e2e` is not run by CI. Install a browser first (`pnpm exec playwright install chromium`). Playwright starts `pnpm dev` on `PORT` (default 3211) with `DATA_BACKEND=v2`, or reuses a server already on that port. `frontend-preflight.spec.ts` checks that model, eval and developer pages render (including folded model ids and percent-encoded developer names), that every folded model id resolves, and that the comparison slices the API serves match the snapshot's comparison tables. `collection-embeds.spec.ts` checks the collection-study embeds under `/embed/eval/*`.

## Deploy

GitHub ([`evaleval/eval-cards`](https://github.com/evaleval/eval-cards)) is the source of truth; the Space is a mirror. Make changes on GitHub, not on the Space.

`.github/workflows/ci.yml` runs on every pull request and push to `main`: `scripts/check_code_hygiene.py` on added lines, `pnpm exec tsc --noEmit` and `pnpm vitest --run` (with LFS checked out).

On every push to `main` (and on manual `workflow_dispatch`), `.github/workflows/sync-to-hf-space.yml` runs three jobs:

- `test`: `pnpm install --frozen-lockfile`, `pnpm exec tsc --noEmit` and `pnpm vitest --run` on Node 24, with LFS checked out.
- `integrity`: `pnpm test:integrity` against `warehouse/latest`. It may fail without blocking anything.
- `sync`: runs only if `test` passes. It checks out with LFS and uploads the tree to the Space with `huggingface/hub-sync`, using the `HF_TOKEN` repository secret (a token with write access to the `evaleval` org). The Space then builds the root `Dockerfile`.

The Space picks its snapshot when the image is built, so a snapshot published later does not reach the site by itself. `.github/workflows/rebuild-on-new-snapshot.yml` runs hourly (and on `workflow_dispatch` or a `snapshot-published` `repository_dispatch`). It compares the `generated_at` the Space serves at `/api/backend-manifest` with the newest snapshot's manifest. If the Space is `RUNNING` and behind, it requests a factory rebuild through the Hub API with the same `HF_TOKEN`, then waits for the new snapshot to be served and fails if it isn't. A plain restart would reuse the cached image and keep the old snapshot. The workflow does nothing while the Space is building, paused or in an error state.

The Space reads `sdk: docker` and `app_port: 3000` from the front matter at the top of this file; keep that block.

### Docker

```bash
docker build -t eval-cards .
docker run -p 3000:3000 eval-cards
```

The build needs network access to Hugging Face. It uses `--build-arg SNAPSHOT_URL=...` if given, otherwise the newest snapshot from `scripts/resolve-latest-snapshot.mjs`, builds against it with `DATA_BACKEND=v2`, and saves the URL to `.resolved-snapshot-url` in the image. At start the entrypoint uses a runtime `SNAPSHOT_URL` if one is set (otherwise the saved one), starts `next start` on `$PORT` (default 3000) and runs `scripts/warm-startup-cache.mjs` against it. Overriding `SNAPSHOT_URL` at runtime does not change pages that were prerendered at build time.

## Repository layout

- `app/`: Next.js App Router pages, `app/api/*` JSON routes and `app/api/og/*` OpenGraph images.
- `components/`: React components (`ui/` holds shadcn primitives).
- `lib/`: data access (`duckdb.ts`, `view-data.ts`, `sidecars.ts`, `data-backend.ts`, `hf-data.ts`) and display logic.
- `content/tutorials/`: Markdown guides served under `/help/<slug>`.
- `data/`: small checked-in data (`benchmarks/name-spellings.json`, `survey/eval-schema-fields.json`); everything else there is build output and gitignored.
- `metadata/`: `benchmark_known_issues.json`, read by `lib/known-issues.ts`.
- `public/`: static assets, organisation logos and tutorial screenshots.
- `scripts/`: build steps, snapshot resolution, the model redirect generator, start-up warm-up, code-hygiene check, test fixture builders and screenshot capture.
- `tests/`: Vitest suite, `tests/fixtures/` and the Playwright specs in `tests/e2e/`.
- `.github/workflows/`: `ci.yml` (PR and `main` checks), `sync-to-hf-space.yml` (deploy mirror) and `rebuild-on-new-snapshot.yml` (rebuilds the Space when a newer snapshot is published).
- `.agents/`, `.claude/`: coding-agent skills and settings.
