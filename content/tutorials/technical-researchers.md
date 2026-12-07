# Evaluation Cards for Technical Researchers

*How evaluation researchers and model developers use Evaluation Cards to audit published numbers, compare setups, and close reporting gaps.*

> **Prerequisite:** skim the [Quickstart](quickstart.md) first for an overview of the five signals.

---

## Why this matters for your work

Published benchmark numbers rarely ship with all the prompts, decoding settings, harness versions, seeds, or evaluator metadata needed to interpret or reproduce them. Evaluation Cards canonicalizes reporting from papers, model cards, and leaderboards into a single structured corpus where undisclosed details are shown explicitly rather than silently dropped.

The design principles that matter most for technical work:

- **Every score is attributed to its source document.** Provenance is first-class.
- **Missing values are never imputed.** A blank means "not reported," never an estimate.
- **Evaluator identity is preserved.** First-party (developer) and third-party (independent) runs stay separate.
- **Snapshot discipline.** Corrections are versioned in new snapshots rather than edited retroactively, so analyses stay reproducible against a dated snapshot.

Run-level records are available from [Every Eval Ever](https://github.com/evaleval/every_eval_ever), the structured datastore behind the corpus. If there is a feature or schema field that would help your work, suggest it on the [public roadmap](https://changemap.co/evaleval/evalcards/).

---

## Finding models, developers, and benchmarks

- **Models index** (`/models`): search for any model, filter by parameter range (`< 1B` … `> 1T`, with labelled stops at 8B/32B/128B/500B plus *Unknown size*), and select up to four models to compare side by side.

  > 🖼️ **Screenshot — `models-index.png`**
  > *What to capture:* The Models index controls (parameter slider, Models/Developers toggle, "selected to compare" counter).

- **Developers view**: switch **Models → Developers** on `/models` to inspect an organization's footprint across all of its models.

  > 🖼️ **Screenshot — `models-developers.png`**
  > *What to capture:* The `/models` page with the **Developers** tab active.

- **Benchmarks index** (`/evals`): browse benchmarks by capability category, interaction style (agent / non-agent), and relevance, or open any benchmark to inspect its leaderboard and signal breakdown.

  > 🖼️ **Screenshot — `benchmarks-index.png`**
  > *What to capture:* The Benchmarks index.

---

## Working through a model page, section by section

### Header
Model name, developer, release date, modalities (e.g. *image, text → text*), and the canonical model ID (`<dev>/<model>`) used for citations. If you publish models, confirm these fields first—errors in release date or identity propagate to downstream charts.

> 🖼️ **Screenshot — `model-header.png`**
> *What to capture:* The top of a model page.

### `Documented` bar and "Who reported its results"
Near the top of the page, the **`Documented`** bar shows what share of the model's reported scores disclose every applicable setup item. Next to it, **Who reported its results** splits the record into first-party (developer) vs third-party (independent) evaluations.

A category covered only by first-party runs has no independent corroboration; treat it as a blind spot when auditing, or as a priority for external evaluation if you are the developer.

### Capability profile
A benchmark-first summary grouped by capability area. Each dot represents a benchmark placed by where the model stands among peers. Only benchmarks with at least five reported models appear here; use **Reported metrics** for the full table.

### Reported metrics
Each benchmark is one row showing the model's score, peer rank, and the **range** of reported scores when multiple sources disagree. Use the search box and category chips to focus on a domain (math, safety, agentic, software engineering, …). Expand any row to inspect each source's score, generation settings, harness, and per-result **flags** showing which signals it trips.

> 🖼️ **Screenshot — `model-reported-metrics.png`**
> *What to capture:* Reported metrics with a row expanded, showing each source's score, settings, and per-result flags.

---

## Reading the five signals rigorously

| Signal | What to inspect | Technical caution |
|---|---|---|
| **R · Reproducibility** | Disclosure of up to eight setup items: decoding, reasoning budget, output length, harness, harness version, context handling, test set, and attempts (each checked where applicable). | "Reproducible in principle" ≠ "reproduced." Passing this check means the setup was disclosed, not that an independent party re-ran it. |
| **S · Saturation** | An index over the top five models on the benchmark relative to test-set sampling noise; higher means top models are harder to separate. | A small lead on a saturated benchmark carries little statistical signal. |
| **C · Completeness** | How much of the benchmark's card and metadata is populated. | Describes the benchmark's documentation, not the quality of a single run. |
| **P · Provenance & Risk** | First-party vs third-party reporting, verified submitter badges, and **IBM Risk Atlas** risk domains. | First-party numbers are not wrong, but they are not independent. Check who reported a score before ranking. |
| **X · Comparability** | Split, metric variant, setup, and unit differences across runs on the same benchmark. | Two scores under the same benchmark name may use different splits or setups. Do not rank across flagged incomparable runs. |

---

## Reporting checklist for model and benchmark teams

If you publish models or benchmarks, most signal gaps are straightforward to close before release:

### Reproducibility: make every run re-runnable
- Publish the exact **harness name and version** (framework + commit/tag) and link runnable code or configs.
- State **decoding settings** (temperature, top-p, seeds) and **output length** (max tokens) whenever sampling applies, plus **reasoning budget** for reasoning runs.
- State the **test set** (split, subset, or item count), and for agentic evaluations report **attempts** and **context handling**.

### Saturation and completeness: pick informative benchmarks
- Check a benchmark's **Saturation** signal before leading with it in a release report.
- Prefer benchmarks with well-documented cards; if you authored a benchmark, complete its card fields (goal, dataset, methodology, limitations).

### Provenance and comparability: make results verifiable
- Enable independent **third-party evaluation**, especially for safety and agentic claims.
- Use standard splits, metric definitions, and units, and check the benchmark's **Leaderboard** page to see how other teams report it.

> 🖼️ **Screenshot — `benchmark-leaderboard.png`**
> *What to capture:* A benchmark's leaderboard, with each source listed separately.

### Pre-launch checklist
Before your next model or benchmark release, verify that every headline claim ships with:

- [ ] Harness name + version and a link to runnable code or config
- [ ] Decoding settings, output limits, and seeds (or reasoning/agent settings where applicable)
- [ ] Exact split, metric name, and units matching standard reporting for that benchmark
- [ ] Coverage beyond general capability (e.g. safety, robustness, or domain-specific evaluations)
- [ ] At least one path to independent third-party evaluation for key claims
- [ ] A stable, dated source document (and optional submission to [Every Eval Ever](https://github.com/evaleval/every_eval_ever) or a [verified organization account](get-verified.md))

---

## Limitations and snapshot discipline

1. **Comparability is bounded by setup.** Respect comparability flags when ranking models or running meta-analyses.
2. **Coverage ≠ quality.** A large result count with thin setup metadata is weaker evidence than fewer, well-documented independent runs.
3. **The corpus reflects what was reported, not everything that exists.** Undisclosed evaluations are absent by definition.
4. **Corrections happen via snapshots.** Because nothing is imputed or edited retroactively, report corrections with a source document so they land in the next snapshot—and always cite `<dev>/<model>` alongside the snapshot date.

➡️ Related: [Policy analysts](policy-analysts.md) · [Quickstart](quickstart.md).
