# AGENTS.md — Architectural & Product Decisions for Evaluation Cards (`eval.cards`)

> **READ THIS BEFORE REFACTORING, REVERTING, OR SIMPLIFYING UI/DATA LOGIC.**
>
> **Core architectural boundary:** Any data tied to benchmarks or models belongs in `evaleval/eval-entity-registry`, and data operations (saturation, categorization, version lineage, parent/family hierarchy) belong in `evaleval/eval_cards_backend_pipeline`. The frontend (`eval-cards`) should surface what is pre-computed; any serving-side stopgaps below (e.g. `EXCLUDED_BENCHMARKS`, `lib/benchmark-versions.ts`) are explicitly tracked by upstream issues (`eval-entity-registry#117`, `eval_cards_backend_pipeline#86`) to be retired once materialized in snapshots.
>
> Every decision below is **explicitly approved by the project maintainers** and protected by unit tests. Do **not** remove or disable these behaviors without explicit maintainer approval.

---

## `[DECISION-01]` Backend-Published Categories & Saturation (PR #21)

- **Files:** `lib/benchmark-tags.ts`, `lib/saturation-display.ts`, `lib/benchmark-index.ts`, `lib/view-data.ts`, `components/benchmark-table.tsx`, `app/page.tsx`
- **Decision:** Every surface reads the backend-published `derived_tags`, `primary_category`, `tags_basis`, and `saturation` struct directly from the warehouse snapshot (no frontend category inference table or frontend saturation computation). `app/page.tsx` excludes non-capability telemetry rows (`artificial-analysis-llms`) from `AreaShareChart`. Headline `"Reported results"` counts on `/` (`app/page.tsx`) and the site OG card (`app/opengraph-image.tsx`) read `manifest.raw_verified_coverage.total_rows` (counting all benchmark slices and setups, ~365k, matching pre-`b6e2896` `metric_rows_scanned`), while signal percentage ratios keep their own `total_triples` denominators.
- **Tests:** `tests/benchmark-categories-display.test.ts`, `tests/saturation-published-readers.test.ts`, `tests/benchmark-index.test.ts`.

---

## `[DECISION-02]` Model Display Names, Variant Grouping & Merged Leaderboards

- **Files:** `lib/model-variant-parser.ts`, `components/eval-detail.tsx`, `app/models/page.tsx`, `components/model-table.tsx`, `lib/benchmark-glance.ts`, `lib/glance.ts`, `app/api/og/evals/[...id]/route.tsx`
- **Decision:**
  1. **Merged leaderboards (`/evals/[id]`):** One row per model (PR #21) with each source reading and secondary arm tucked beneath it; headline readings drive counts, ranks, scale, and charts, and mean/best modes never combine readings with differing stated conditions.
  2. **Models index (`/models`):** `groupModelVariants` groups inference/scaffold flavors under each base model by default (controlled by a visible checked-by-default `"Combine model config"` checkbox with expandable `+N configs` rows + modifier pills).
  3. **Glance headlines & OG cards:** `selectGlanceHeadline` skips duplicate base-model variants when picking the #2 runner-up, scoped by `(developer, baseKey)` so distinct developers with overlapping model names never collide.
- **Non-negotiable guardrails (preserve these!):**
  - Keep `lib/model-display-name.ts` safe-digit behavior (e.g. `LFM2 1.2B` must stay `LFM2 1.2B`, never `Lfm2.1 2B`).
  - Keep developer canonicalization aligned with `OFFICIAL_DEVELOPER_NAMES` in `lib/known-developers.ts`.
- **Tests:** `tests/model-variant-parser.test.ts`, `tests/merged-model-grouping.test.ts`, `tests/eval-detail-protocol-columns.test.ts`, `tests/benchmark-glance.test.ts`.

---

## `[DECISION-03]` Model-Page Multi-Subtask Suite Grouping

- **Files:** `lib/model-suite-groups.ts`, `components/benchmark-detail.tsx`
- **Decision:** Multi-subtask benchmark suites (especially Vals.ai benchmarks such as `Legal Index`, `FAB v2.1`, `EMB v1.1`, `Finance Index`, `Robo Bench`) arrive as flat task-split rows on model pages. We fold them into expandable suites strictly at the display layer via:
  - **Rule B:** Curated `KNOWN_SUITE_PATTERNS` in `lib/model-suite-groups.ts`.
  - **Rule C:** Same-source `<prefix> overall` + `<prefix> <subtask>` grouping.
- **Non-negotiable guardrails (preserve these!):**
  - Never mutate `hierarchy.json` in `lib/clean-hierarchy.ts` to synthesize parent-child nodes for unparented rows (covered by `tests/clean-hierarchy.test.ts`); upstream parent mappings are tracked in `eval-entity-registry#117` and `eval_cards_backend_pipeline#86`.
  - Never merge unrelated distinct benchmarks that merely share an evaluator prefix (e.g., keep `SWE-Bench Pro`, `Terminal-Bench 2.0`, and `Terminal-Bench 2.1` separate).
- **Tests:** `tests/model-suite-groups.test.ts`, `tests/clean-hierarchy.test.ts`.

---

## `[DECISION-04]` Low-Signal Benchmark Filter (Checked & Hidden by Default)

- **Files:** `lib/benchmark-index.ts`, `lib/view-data.ts`, `lib/glance.ts`, `app/evals/page.tsx`, `components/benchmark-detail.tsx`
- **Decision:** Many ingested benchmarks evaluate only a single model or a handful of niche community models with no major-lab coverage, cluttering `/evals` and model detail pages.
  - **Exact definition (`isLowSignal` in `lib/benchmark-index.ts`):** A benchmark is low-signal if **either**:
    1. `modelsCount <= 1` (single model in total), **or**
    2. `knownDeveloperModelsCount < 5` (fewer than 5 distinct models from `OFFICIAL_DEVELOPER_NAMES`).
  - **Computed server-side:** `known_developer_models` is aggregated in the existing `eval_results_view` query in `loadBenchmarkIndex` (`lib/view-data.ts`) and propagated onto `BenchmarkIndexEntry` and `ModelGlance["benchmarks"]`.
  - **Default ON (`DEFAULT_HIDE_LOW_SIGNAL = true`):** Both `/evals` and model detail pages (`Reported metrics`) display a **visible, checked** `"Hide low-signal benchmarks"` checkbox by default (not buried inside a collapsed dropdown), with an empty-state `"Show low-signal benchmarks"` escape hatch when all rows on a niche model are filtered out.
- **Tests:** `tests/benchmark-index.test.ts` (`describe("isLowSignal", ...)`).

---

## `[DECISION-05]` Default Sort on `/evals` Is "Most Relevant"

- **Files:** `lib/benchmark-index.ts`
- **Decision:** `DEFAULT_BENCHMARK_SORT = "relevance"` (`Most relevant`), listed first in `BENCHMARK_SORTS`. Do not revert to `"recent"` unless explicitly asked.

---

## `[DECISION-06]` Mobile Layout on `/evals`

- **Files:** `app/globals.css`, `components/benchmark-table.tsx`, `components/evaluator-table.tsx`, `app/evals/page.tsx`
- **Decision:** On viewports `< 640px`, `/evals` must never force a horizontal scrollbar (`min-width: 600px` is removed on mobile). The table collapses to a 2-column layout (`Benchmark` + `Models`) with a compact inline metadata strip (category dot + label, source summary, `R · S · P · C · X` squares), full-width search, and clamped filter dropdowns.

---

## `[DECISION-07]` `/about` Page, Tutorials Scope & Editorial Tone

- **Files:** `app/about/page.tsx`, `lib/tutorials.ts`, `components/cite-block.tsx`, `components/contribute-section.tsx`, `content/tutorials/*.md`, `public/tutorials/screenshots/*`, `next.config.mjs`
- **Decision:**
  1. **Layout & copy:** Keep `/about` calm and hairline-divided (avoid heavy boxed card grids), **without** an in-page jump-nav strip under the header. Keep prose plain, direct, and factual — avoid dramatic LLM-style aphorisms (e.g., never write *"Every published evaluation is a claim — and every absent field is a claim not made"*).
  2. **Five trust signals:** The site has **five** trust signals (`R · S · P · C · X`: Reproducibility, Saturation, Provenance, Completeness, Comparability) — never refer to "four signals" or the deprecated "five-level hierarchy".
  3. **BibTeX blocks:** Always word-wrap `<pre>` in `components/cite-block.tsx` (`whitespace-pre-wrap break-words`) while copying the exact unmodified BibTeX string.
  4. **Pertinent guides only:** Keep only the 3 relevant guides (`quickstart`, `technical-researchers`, `policy-analysts`) and the technical docs (`what-its-built-on`, `how-signals-are-computed`, `get-verified`, plus external link for `cross-post-to-hugging-face`), with redirects from legacy `/help/evaluation-researchers`, `/help/model-developers`, and `/help/policymakers`. Do **not** re-add `general-public` or `journalists` guides, and do **not** reference removed **Summary View / Researcher View** toggles.
  5. **Cross-post to HF link:** `"Cross-post EEE results to Hugging Face"` must link directly to `https://huggingface.co/blog/eee-community-evals` (with redirect from `/help/cross-post-to-hugging-face` in `next.config.mjs`).
  6. **Tutorial screenshots:** Keep screenshots in `public/tutorials/screenshots/` synced with the current UI (`01-home-overview.png` through `11-insights-overview.png` + `verified-checkmark.gif`).

---

## `[DECISION-08]` OpenGraph Thumbnails & Build Hygiene

- **Files:** `app/api/og/_shared.ts`, `app/api/og/**`, `app/opengraph-image.tsx`
- **Decision:**
  - Production domain is `eval.cards` (never `evalcards.evalevalai.com`).
  - Keep the brand bar at the **top** of OG cards so X/Twitter's bottom-left domain pill never overlaps content.
  - Never use dynamic `createRequire` / `nodeRequire.resolve(relPath)` in `app/api/og/_shared.ts` — Next.js imports `app/opengraph-image.tsx` across routes, and a dynamic require triggers webpack `Critical dependency` warnings and severe dev-server compile slowdowns. Load bundled Geist `.ttf` files directly via `fs.readFileSync(path.join(process.cwd(), "node_modules", relPath))`.
- **Tests:** `tests/og-thumbnails.test.ts`.

---

## `[DECISION-09]` Local Verification & Snapshot Usage

- **Always use `file://` for local snapshots:** `lib/sidecars.ts` only reads local sidecar JSON files when `SNAPSHOT_URL` starts with `file://` (a bare path like `/tmp/snapshot` causes `fetch()` to throw `ERR_INVALID_URL` and 500 `/api/eval-hierarchy` and `/api/backend-manifest`).
- **Use a complete snapshot (parquets + JSON sidecars):** Resolve the newest published snapshot via `node scripts/resolve-latest-snapshot.mjs` when validating changes locally.
- **Test production speed with `next build && next start`:** `next dev` compiles routes lazily and reloads DuckDB per HMR chunk. For realistic latency testing, run `next build`, start `next start`, and warm caches via `node scripts/warm-startup-cache.mjs`.

---

## `[DECISION-10]` Benchmark Version Taxonomy, Naming & Folding

- **Files:** `lib/benchmark-versions.ts`, `lib/benchmark-names.ts`, `lib/benchmark-index.ts`, `lib/glance.ts`, `components/glance.tsx`, `components/benchmark-detail.tsx`
- **Decision:** Benchmark scores are **never** averaged across versions, editions, or companion variants (even minor bugfix patches like Terminal-Bench 2.0 → 2.1 or Vibe Code v1.1 → v1.1.1 shift scores by 10–15 pts). Instead, we classify versioned benchmarks into five types:
  1. **Type 1 · Patch / Maintenance Revisions** (e.g. `Vibe Code v1 → v1.1 → v1.1.1`, `Terminal-Bench 2.0 → 2.1`, `Code Migration v1 → v1.1`, `EMB v1 → v1.1`, `HLAB v1 → v1.1`, `SAGE v1 → v1.1`, `Proof Bench v1 → v1.1`, `CyberBench v1 → v1.1`, `FAB v2 → v2.1`, `FrontierMath v1 → v2`, `DeepSWE 1.0 → 1.1`): folded on model pages under the **newest** revision with an expandable `+N earlier version(s)` drawer; older `/evals/[id]` pages show a superseded-revision notice linking to the latest revision.
  2. **Type 2 · Major Generational Successors** (`ARC-AGI 1/2/3`, `Terminal-Bench 2.1` vs `3.0` vs `4.0`, `RewardBench 1/2`, `BFCL v2/v3/v4`): kept as separate rows on model pages.
  3. **Type 3 · Rolling / Time-Window Editions** (`AIME 2024/2025/2026`, `LiveCodeBench v5/v6`, `LiveBench` dated drops, `HMMT` editions): folded on model pages under the newest edition with an expandable `+N older edition(s)` drawer; older `/evals/[id]` pages link to the newest edition.
  4. **Type 4 · Companion Benchmarks & Subsets** (`Vibe Code Bench` vs `VCB-1-100`, `SWE-bench Verified` vs `Pro` vs `Multimodal`, `MMLU` vs `MMLU-Pro`, `SimpleQA` vs `SimpleQA Verified`): always kept separate.
  5. **Type 5 · Subtask Splits**: folded into expandable suites (`[DECISION-03]`).
- **Naming guardrails:**
  - `normalizeSpacedDecimalVersion` in `lib/benchmark-names.ts` normalizes 3-part semver (`v1 1 1` → `v1.1.1`), acronym-glued versions (`FABv2-1` → `FAB v2.1`), hyphen-glued versions (`VCB-1-100-v1-1` → `VCB-1-100 v1.1`), and mid-string bare versions (`RoboTwin 2 0` → `RoboTwin 2.0`), while preserving counts (`OpenAI MRCR v2 8 Needle`), dates (`LiveCodeBench v5 24 12 25 2`), and ratios (`Tokyo 24 7`).
  - Redundant trailing `" Overall"` is stripped on standalone benchmarks with no subtask siblings (`Vibe Code v1.1.1`, `VCB-1-100 v1.1`), while kept on multi-subtask suite heads (`Legal Index Overall`, `FAB v2.1 Overall`).
  - `"vibe"` is in `GENERIC_SINGLE_TOKEN_STEMS` and `SHOUTED_WORDS` so Vals.ai's `Vibe Code` never absorbs Reka's `Vibe Eval` and renders as `Vibe Code` (not `VIBE Code`).
  - `stripRedundantSourcePrefix` in `lib/benchmark-names.ts` strips redundant evaluator prefixes already shown in the Source column (`Epoch AI ` / `Epoch-AI ` across all 36 Epoch AI rows, plus `vals-finance-agent-v2` / `vals-science-index`), while preserving creator names that belong to the official benchmark title (`Vals Index`, `OpenAI MRCR`, `HELM`, `Artificial Analysis Intelligence Index`).
  - `EXCLUDED_BENCHMARKS` in `lib/excluded-sources.ts` (enforced in `lib/duckdb.ts` and `lib/clean-hierarchy.ts`) withholds private lab-internal non-benchmark evaluations (`internal-research-debugging-evaluation`, `internal-api-instruction-following-hard`, `meta-internal-coding-bench`) from all views.
- **Model-page sorting & companion adjacency:**
  - `ModelGlance.benchmarks` in `lib/glance.ts` sorts by `DEFAULT_BENCHMARK_SORT` (`"relevance"`, matching `/evals`).
  - Within each category on model pages, `sortWithCompanionAdjacency` (`lib/benchmark-versions.ts`) clusters companion benchmarks and sibling major series immediately adjacent to each other anchored at their highest-relevance member (`Vibe Code v1.1.1` → `VCB-1-100 v1.1`, `Ramp SWE-bench v2` → `Ramp SWE-bench v2 Bash`, `Epoch AI PosttrainBench` → `PosttrainBench Lite`, `ARC-AGI 3` → `2` → `1`, `GPQA Diamond` → `GPQA`, `SWE-bench Verified` → `Pro` → `SWE-bench`), without merging or averaging scores, linking follow-on siblings with a muted `↳` branch mark (`.companion-branch-mark`), tighter vertical spacing + faint dashed inner divider, and wider breathing room between unrelated rows (`.is-companion-start`/`middle`/`end` in `components/detail-redesign.css`).
- **Tests:** `tests/benchmark-versions.test.ts`, `tests/benchmark-index.test.ts`.
