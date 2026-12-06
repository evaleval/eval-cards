# Evaluation Cards for Policymakers

*How to read AI evaluation evidence for governance decisions: what it supports and what it does not.*

> **Prerequisite:** the [Quickstart](quickstart.md) explains the five signals in a few minutes.

---

## The one idea to take away

When a company says "our model scored X% on a safety benchmark," that is a **claim**, not an audited fact. Evaluation Cards exists to show you the *quality of the evidence* behind such claims: who produced it, whether it can be reproduced, and whether it can be fairly compared to anyone else's number.

For policy, the headline score is rarely the variable that matters. The documentation and independence behind it usually are.

> 🖼️ **Screenshot — `home-hero.png`**
> *What to capture:* The homepage with the corpus totals.

---

## What the corpus does and does not tell you

**It does:**
- Aggregate how thousands of models have been evaluated, across many independent reporting organizations.
- Make explicit *what was not disclosed*, treating undocumented setups as a measurable gap, not an oversight.
- Distinguish a developer's own results from independent third-party evaluations.

**It does not:**
- Certify that any model is "safe," "compliant," or "best." There is no overall ranking or seal of approval.
- Fill in missing data. A blank means "not reported," never an estimate.
- Replace an audit. It tells you how *auditable* a claim currently is.

---

## Reading the five signals as a governance lens

> 🖼️ **Screenshot — `home-signals.png`**
> *What to capture:* The five signals on the homepage.

| Signal | Governance question | Why it matters for policy |
|---|---|---|
| **Reproducibility** | Could an independent party verify this claim? | A score that cannot be reproduced cannot be relied on for oversight. Each result is checked against eight setup items, and a result that leaves any applicable item undisclosed is flagged with a reproducibility gap. |
| **Saturation** | Does this benchmark still separate frontier models? | When the top models score almost the same, a small lead says little, and a requirement tied to that benchmark will not tell models apart. |
| **Completeness** | Is the benchmark documented well enough to know what a score means? | If the benchmark card is mostly empty, it is unclear what capability or risk the score speaks to. |
| **Provenance & Risk** | Who ran the evaluation, and what real-world risk does it speak to? | Self-reported results lack independent corroboration. Results map to **IBM Risk Atlas** risk domains, connecting scores to recognized risk categories. |
| **Comparability** | Can these two models actually be compared on this benchmark? | "Model A beats Model B" is often invalid if they used different setups. The site flags when a comparison is not legitimate. |

---

## First-party vs third-party: the independence check

The single most useful view for governance is **"Who reported its results"** at the top of any model page. It splits a model's results into:

- **First-party**: produced by the model's own developer.
- **Third-party**: produced independently.

> 🖼️ **Screenshot — `model-header.png`**
> *What to capture:* The top of a model page, with the "Who reported its results" first-party vs third-party breakdown.

In the captured example, a flagship model's record was **34 first-party / 277 third-party** results out of 323. A category with **no independent evaluations** is a place where policy should not lean on the numbers without seeking corroboration.

---

## A short workflow for a policy question

Suppose you need to assess the evidence base for a specific model.

1. **Open its page.** Models → search the model.
   > 🖼️ **Screenshot — `models-index.png`**
   > *What to capture:* The Models index list.

2. **Read the `Documented` bar.** This is, at a glance, how much of the record is fully documented. Treat a low number as "claims that are hard to verify."

3. **Check "Who reported its results"** for independence.

4. **Check "Reported metrics"** for *what risk areas were evaluated at all.*
   > 🖼️ **Screenshot — `model-reported-metrics.png`**
   > *What to capture:* The Reported metrics section.

5. **Note the date.** The corpus is versioned; cite the date.

---

## Looking up a benchmark

When a claim cites a specific benchmark ("scores X on a safety benchmark"), the **Benchmarks** tab lets you check what that benchmark actually measures before you weigh the number. Each benchmark's **Benchmark card** states what it tests, its limitations and known issues, and links to the source, and its **Comparability** signal flags whether scores on it agree across reporters.

> 🖼️ **Screenshot — `benchmarks-index.png`**
> *What to capture:* The Benchmarks index.

> 🖼️ **Screenshot — `benchmark-card.png`**
> *What to capture:* A benchmark's card (what it measures and its caveats).

---

## What you can responsibly say

✅ *"As of the [date] corpus, X% of this model's reported results are fully documented, and Y% come from independent evaluators."*

✅ *"There are no reported [safety / robustness / fairness] evaluations for this model in the corpus."* (Absence is itself a finding.)

❌ *"This model is the safest"* / *"This model ranks #1."* The corpus does not certify, and there is no overall ranking.

❌ Treating a missing value as a low score, or a high score with weak signals as a strong claim.

---

## Why the framing matters

Evaluation Cards deliberately treats an undisclosed detail as **a claim intentionally not made**, not an error. For policy this is the useful posture: it shifts the question from *"what's the number?"* to *"how much can we trust and verify this number, and who stands behind it?"* That is the question governance actually needs answered.

➡️ Related: [Journalists](journalists.md) (sourcing claims responsibly) · [Evaluation researchers](evaluation-researchers.md) (deeper methodology).
