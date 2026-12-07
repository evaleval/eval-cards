# Evaluation Cards for Policy Analysts

*How to assess AI evaluation evidence for governance, oversight, and risk analysis: what the corpus supports and what it does not.*

> **Prerequisite:** the [Quickstart](quickstart.md) introduces the five signals in a few minutes.

---

## Start with the evidence, not the headline score

When a model release cites a high benchmark score, that number is a reported claim whose evidentiary value depends on who ran the test, whether the setup was disclosed, and whether the benchmark still distinguishes models. Evaluation Cards surfaces those underlying facts alongside the score so policy analysts can judge how verifiable and independent a claim is.

> 🖼️ **Screenshot — `home-hero.png`**
> *What to capture:* The homepage with the corpus totals.

---

## What the corpus does and does not tell you

**It does:**
- Aggregate reported evaluations across thousands of models, benchmarks, and reporting organizations.
- Make missing documentation explicit instead of quietly omitting it.
- Separate a developer's own first-party results from independent third-party evaluations.
- Map benchmarks to **IBM Risk Atlas** risk domains and capability areas so coverage gaps are visible.

**It does not:**
- Certify that any model is safe, compliant, or best overall. There is no aggregate score or seal of approval.
- Estimate or fill in missing numbers. A blank means "not reported," never a zero or a guess.
- Replace an independent audit. It shows how auditable existing public claims are today.

---

## Reading the five signals as a governance lens

> 🖼️ **Screenshot — `home-signals.png`**
> *What to capture:* The five signals on the homepage.

| Signal | Governance question | Why it matters for policy |
|---|---|---|
| **R · Reproducibility** | Could an independent party verify this claim? | A result that omits applicable setup details (harness version, decoding, output limits, or agent settings) cannot be independently re-run for oversight. |
| **S · Saturation** | Does this benchmark still separate frontier models? | When the top five models sit close to the ceiling or within sampling noise, thresholds tied to that benchmark stop distinguishing capability levels. |
| **C · Completeness** | Is the benchmark documented well enough to interpret the score? | If a benchmark card leaves its task, dataset, or limitations undocumented, it is unclear what capability or risk a score actually represents. |
| **P · Provenance & Risk** | Who ran the evaluation, and what risk domain does it address? | Self-reported scores lack independent corroboration. Third-party runs and **IBM Risk Atlas** mappings help tie scores to recognized risk categories. |
| **X · Comparability** | Can two models actually be compared on this benchmark? | Cross-model claims break down when runs use different splits, metrics, or settings; flagged rows warn against direct rankings. |

---

## Checking independence and coverage blind spots

Two views give the fastest governance read:

1. **"Who reported its results" on any model page.** At the top of a model's page, this bar separates **first-party** (developer-reported) runs from **third-party** (independent) runs. A domain with only first-party results—or no reported results at all—warrants corroboration before relying on it in policy analysis.

   > 🖼️ **Screenshot — `model-header.png`**
   > *What to capture:* The top of a model page, with the "Who reported its results" first-party vs third-party breakdown.

2. **The Coverage & Provenance Matrix on `/insights`.** Across frontier labs and capability areas (including Safety & Robustness, Agents, Coding, and Reasoning), the matrix shows which lab models have independent third-party coverage, which rely only on first-party numbers, and where evaluation blind spots remain. You can add any model or benchmark from the full corpus to compare specific systems side by side.

---

## A short workflow for a policy question

Suppose you need to review the public evaluation record for a specific model or claim:

1. **Open the model page.** Go to **Models** (`/models`), search for the model, and open its card.

   > 🖼️ **Screenshot — `models-index.png`**
   > *What to capture:* The Models index list.

2. **Check the `Documented` bar and "Who reported its results."** Together they show how much of the model's record discloses its full setup and what share comes from independent evaluators.

3. **Inspect "Reported metrics" by category.** Filter by relevant risk or capability areas (such as *safety*, *robustness*, *hallucination*, or *agentic*) to see what was evaluated, what is missing, and whether multiple sources agree.

   > 🖼️ **Screenshot — `model-reported-metrics.png`**
   > *What to capture:* Reported metrics with a row expanded, showing each source's score, settings, and per-result flags.

4. **Check the benchmark itself.** When a brief or release highlights a specific benchmark, look it up under **Benchmarks** (`/evals`) and read its **Benchmark card** (what it measures, known limitations, saturation, and provenance) before weighing the number.

   > 🖼️ **Screenshot — `benchmarks-index.png`**
   > *What to capture:* The Benchmarks index.

   > 🖼️ **Screenshot — `benchmark-header.png`**
   > *What to capture:* The top of a benchmark's page, showing its header, At a glance summary, and charts.

5. **Cite the snapshot date.** Because the corpus updates as new evaluations are published, always record the date alongside any figure or coverage count.

---

## What you can responsibly state

- ✅ *"As of [date], X% of this model's reported evaluations disclose their applicable setup details, and Y% come from independent third-party evaluators."*
- ✅ *"No public evaluations in the [safety / robustness] category appear for this model in the [date] snapshot."* (Absence of reporting is itself a verifiable finding.)
- ❌ *"This model is the safest"* or *"ranks #1 overall."* The corpus does not issue certifications or composite rankings.
- ❌ Treating an unmeasured benchmark as a low score, or citing a high score on a saturated or incomparable benchmark without noting its signal caveats.

➡️ Related: [Technical researchers](technical-researchers.md) · [Quickstart](quickstart.md).
