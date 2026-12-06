# Evaluation Cards for Evaluation Researchers

*How to use Evaluation Cards as a working tool for studying, auditing, and comparing model evaluations.*

> **Prerequisite:** skim the [Quickstart](quickstart.md) first for the five signals.

---

## Why this matters for your work

If you study evaluations, you already know the core problem: published benchmark numbers are rarely accompanied by the prompts, decoding settings, harness versions, seeds, or evaluator identity needed to interpret or reproduce them. Evaluation Cards canonicalizes heterogeneous reporting into a single structured corpus where the **absence** of those details is recorded explicitly rather than silently dropped.

The design principles that matter most for research use:

- **Every score is attributed to its source document.** Provenance is first-class.
- **Missing values are never imputed.** A blank is "not reported," never a guessed number.
- **Evaluator identity is preserved.** First-party and third-party results are kept distinct.
- **Snapshot discipline.** No retroactive edits; corrections are versioned. Your analyses are reproducible against a dated snapshot.

Some of our next steps are aimed squarely at research use, including making **all evaluation data, metadata plus run-level results, downloadable** directly from Evaluation Cards. In the meantime, run-level data is available from [Every Eval Ever](https://github.com/evaleval/every_eval_ever), the structured datastore that powers the corpus. If there's a feature that would help your work, tell us on the [public roadmap](https://changemap.co/evaleval/evalcards/). We'd love to build what the research community needs, so let us know.

---

## The per-result view

On a model page, the per-result detail sits under **Reported metrics**. Expanding a row exposes the per-result granularity behind the summary numbers: setup variants, splits, source harnesses, and the source each number came from.

---

## Working through the page, section by section

### Header
Model name, developer, release date, modalities (e.g. *image, text → text*), and the model ID. The identifier (`<dev>/<model>`) is what you cite.

> 🖼️ **Screenshot — `model-header.png`**
> *What to capture:* The top of a model page.

### Who reported its results
A first-party / third-party split as a bar at the top of the page. This is the provenance signal made concrete. In the captured example (*Claude Opus 5.5*, 323 results): **34 first-party** vs **277 third-party**, with 12 other.

For research: a category that is **entirely first-party** is a known blind spot: there is no independent corroboration of those numbers.

### Capability profile
A benchmark-first view grouped by capability area. Each dot is a benchmark, placed by where the model stands among the models reported on it. Only benchmarks with at least five reported models appear here, so use Reported metrics for the full list.

### Reported metrics
This is where you read off the actual numbers. The section has a metric bar, a search box, and category chips. There is one row per benchmark, with the model's score, its rank among peers, and the **range** of reported scores when sources differ. Expand any row to see each source's score, its generation settings, and the per-result **flags** for the signals that result trips. Rows reported by more than one source are where divergence is easiest to spot.

> 🖼️ **Screenshot — `model-reported-metrics.png`**
> *What to capture:* Reported metrics with a row expanded, showing each source's score, settings, and per-result flags.

The category chips narrow the list to one category (math, safety, agentic, …).

---

## Reading the five signals rigorously

| Signal | What to inspect | Research caution |
|---|---|---|
| **Reproducibility** | Disclosure of the eight setup items: decoding, reasoning budget, output length, harness, harness version, context handling, test set, and attempts, each where it applies. | "Reproducible in principle" ≠ "reproduced." A result with no reproducibility gap discloses its setup; nobody has necessarily re-run it. |
| **Saturation** | An index over the top five models on the benchmark; higher means they are harder to tell apart. | A lead on a saturated benchmark says little about which model is stronger. |
| **Completeness** | How much of the benchmark's card is filled in. | It describes the benchmark's documentation, not any single result. |
| **Provenance & Risk** | First- vs third-party; mapping to **IBM Risk Atlas** risk domains. | First-party numbers are not wrong, but they are not independent. Check who reported a result before ranking. |
| **Comparability** | Split, metric variant, and unit differences within the same benchmark. | Two "MMLU" numbers may use different splits or metrics, flagged here. Do not rank across incomparable setups. |

---

## Comparing models and benchmarks

- **Models index** (`/models`): filter by parameter range (`< 1B` … `> 1T`, labelled stops at 8B/32B/128B/500B, plus an *Unknown size* option), and toggle **Models ↔ Developers**.

  > 🖼️ **Screenshot — `models-index.png`**
  > *What to capture:* The Models index controls (parameter slider, Models/Developers toggle, "selected to compare" counter).

- **Side-by-side compare:** select up to four models via the **Add to compare** buttons.
  > ⚠️ *As of this writing the populated compare view is intermittently unavailable on the beta backend (cold-start errors). If it fails, retry after a few seconds.*

- **Benchmarks index** (`/evals`): filterable by **interaction style** (agent / non-agent) and category.

  > 🖼️ **Screenshot — `benchmarks-index.png`**
  > *What to capture:* The Benchmarks index.

---

## Limitations

1. **Comparability is bounded by setup.** The site flags when two scores under the same benchmark are not directly comparable, so respect those flags in any ranking or meta-analysis.
2. **Coverage ≠ quality.** Many results with weak documentation can look like "good coverage." Weight by the signals.
3. **The corpus reflects what was reported, not all that exists.** Undisclosed evaluations are absent by definition.
4. **Pin a date.** Cite `<dev>/<model>` identifiers plus the date so your analysis is reproducible.

➡️ Related: [Policymakers](policymakers.md) (governance framing) · [Quickstart](quickstart.md).
