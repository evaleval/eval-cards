# AGENTS.md

This is the Next.js frontend for Evaluation Cards (`eval.cards`), which shows published AI evaluation results for models and benchmarks.

Data about benchmarks and models (identity, categories, saturation, hierarchy, version lineage) is produced upstream in `evaleval/eval-entity-registry` and `evaleval/eval_cards_backend_pipeline` and published in the snapshot. This frontend reads that data as published and does not infer or recompute it; a missing or wrong value is fixed upstream.

Some grouping in `lib/` fills gaps the snapshot does not yet cover: benchmark version folding (`lib/benchmark-versions.ts`), suite grouping on model pages (`lib/model-suite-groups.ts`), the per-family rules in `lib/clean-hierarchy.ts` and the excluded-benchmarks list (`lib/excluded-sources.ts`). These are stopgaps tracked in `eval-entity-registry#117` and `eval_cards_backend_pipeline#86`: keep them working, but do not extend them as if they were the design, and do not delete them until the data they replace is published.

## Working here

- Use pnpm (version pinned in `package.json`). See `README.md` for setup, deployment and the full script list.
- Run unit tests as CI does: `pnpm vitest --run`. Plain `pnpm test` starts watch mode in a terminal.
- Parquet test fixtures, screenshots and org logos are Git LFS objects. Without `git lfs pull`, tests that read fixtures fail with a DuckDB "No magic bytes found" error; that is a missing checkout, not a code failure.
- `next build` ignores type errors, so run `pnpm exec tsc --noEmit` (as CI does) before finishing. CI also runs `python3 scripts/check_code_hygiene.py --diff origin/main...HEAD` on added lines.
- Lint is not set up: there is no ESLint dependency or config, and `pnpm lint` stops at an interactive setup prompt.
- To run against data, set `DATA_BACKEND=v2` and `SNAPSHOT_URL` to a snapshot directory. `SNAPSHOT_URL` must be a `file://` URL or an `https://huggingface.co/.../resolve/...` URL; a bare filesystem path breaks the routes that read the snapshot's JSON sidecars. `node scripts/resolve-latest-snapshot.mjs` prints the URL of the newest published snapshot.
- `next dev` compiles routes on first request and is not representative of production latency. Measure with `pnpm build && pnpm start`, then `node scripts/warm-startup-cache.mjs` to pre-load the heavy endpoints.

## Invariants

Scores and data:

- Never average or pool scores across benchmark versions, editions or companion variants. Small revisions move scores by many points, so a pooled number describes no benchmark. Folding older versions under the newest on a page is display only; each version keeps its own scores.
- When a leaderboard combines several sources' readings of one model (mean or best), it combines only readings with the same stated conditions on the same published scale. Readings under different conditions are different measurements.
- Show categories and saturation exactly as the snapshot publishes them. Do not add frontend rules that infer a category or compute saturation.
- Grouping the snapshot does not provide is done at display time. Do not add parent or child nodes to the hierarchy to get it, and do not group distinct benchmarks because they share an evaluator or name prefix.

Product:

- There is one reading view. The Summary/Researcher switch was retired; do not reintroduce it or write copy that mentions it. `components/audience-mode-provider.tsx` pins every component to the detailed branch, so the other branches still in components are dead code, not a supported mode.
- Hiding low-signal benchmarks by default (on `/evals` and model pages) and sorting `/evals` by relevance by default are deliberate product choices, not leftovers to simplify away.
- `/evals` must not scroll horizontally on narrow screens; columns collapse instead.

Copy and branding:

- User-facing copy is plain and factual, without dramatic phrasing.
- The site has five trust signals: Reproducibility, Saturation, Provenance, Completeness and Comparability. Do not call them four signals or describe them as levels of a hierarchy.
- The production domain is `eval.cards`.
- Open Graph cards keep the brand bar at the top, because X/Twitter draws a domain pill over the bottom-left corner.
- In `app/api/og/_shared.ts`, read fonts from disk with a static `path.join(process.cwd(), "node_modules", ...)`, not a dynamic `require` or `createRequire`. The module is imported across routes, and a dynamic require makes webpack warn and slows every dev compile.

## Tests

A test must be able to catch a plausible bug that no other test catches.

- Do not write tests that read source files and assert on their text, assert on class names or fixed labels in rendered markup, assert that a constant equals its literal, run one obvious input through a function, contain a copy of the function under test, or exist to record what a particular change did.
- Do write tests that pin real branching: boundaries, malformed and ambiguous input, name collisions, null and missing data, score direction (lower is better), and regressions using the input that triggered them.
- Name test files after the unit under test, not after a change ("polish", "redesign").

## Keeping this file useful

This file holds rules and working facts only. Do not append change descriptions, file lists or examples after finishing a task; those belong in the commit message and pull request. Add a rule only when breaking it would cause a problem that reading the code would not reveal, and state the reason.
