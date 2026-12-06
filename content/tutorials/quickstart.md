# Evaluation Cards: Quickstart

*A stakeholder-agnostic guide to getting started. ~6 min.*

> **Heads up: Evaluation Cards is in Beta.** We'd love your feedback: report bugs, request features, or tell us what's confusing through our [feedback form](/about#feedback) or the [public roadmap](https://changemap.co/evaleval/evalcards/). The feedback form is on the **About** page.

> 🖼️ **Screenshot — `home-hero.png`**
> *What to capture:* The homepage hero: the top navigation and the current totals for benchmarks, models, and results.

---

## What Evaluation Cards is

**Evaluation Cards** is a reporting layer over AI model evaluations, built by the [EvalEval Coalition](/about). It collects how AI models are evaluated across many benchmarks and reporting organizations, and also shows **what was left undocumented**.

A benchmark score on its own ("Model X scores 87% on MMLU") tells you very little. Evaluation Cards puts each score in context: *who* ran the evaluation, *how* it was set up, *whether* it can be reproduced, and *whether* it can be fairly compared to another score. The project treats every published evaluation as a **claim**, and every undisclosed detail as **a claim deliberately not made**. Neither is treated as an error.

The homepage shows the current totals for benchmarks, models, and reported results.

> The corpus is **versioned by snapshot**. Numbers will drift as the corpus grows, so always cite the date you saw them.

---

## The five interpretive signals

Every record is assessed against five signals. Learn to read them and most of the site falls into place.

> 🖼️ **Screenshot — `home-signals.png`**
> *What to capture:* The "How far to trust a score" section on the homepage (the five cards: Reproducibility, Saturation, Provenance, Completeness, Comparability).

| Signal | Question it answers | What a low score means |
|---|---|---|
| **R · Reproducibility** | Could a third party re-run this evaluation? | At least one of the eight setup items that applies to the result is undisclosed, such as decoding, output length or the harness version. |
| **S · Saturation** | Can this benchmark still separate frontier models? | The top models score so close together that the benchmark no longer tells them apart. |
| **C · Completeness** | Is the benchmark documented well enough to interpret a score? | Fields of the benchmark card are empty, so it is unclear what the score measures. |
| **P · Provenance & Risk** | Who ran it, and what real-world property does it measure? | Distinguishes **first-party** (the developer) from **third-party** (independent) evaluators. |
| **X · Comparability** | Can two scores on the same benchmark be put side by side? | Different splits, metric variants, or units make a direct ranking invalid. |

A high benchmark score with weak signals is still a weak claim. The signals are how you tell a well-documented result from one you can't check.

---

## Getting around: the top navigation

1. **Overview** (`/`): the corpus totals, the signals explained, and the most reported benchmarks. Start here.
2. **Models** (`/models`): every indexed model. Filter by parameter size, switch between **Models** and **Developers** views, and select up to four models to compare.
3. **Benchmarks** (`/evals`): benchmarks, filterable by interaction style (agent / non-agent) and ~17 categories (Mathematics, Safety, Software Engineering, …).
4. **Insights** (`/insights`): charts that read the whole corpus, such as how often a lab's own score is higher than a third party's.
5. **About** (`/about`): guides like this one, technical documentation on the signals and how to contribute data, the principles behind the corpus, and where to share feedback.

---

## Your first 5 minutes

1. **Open a model page.** Go to **Models**, click any model (e.g. *Claude Opus 4.7*). This page is the model's evaluation record. Behind each number sits more than the page shows: the benchmark's own metadata and the evaluation run details, which is what actually makes the score interpretable.

   > 🖼️ **Screenshot — `model-header.png`**
   > *What to capture:* The top of a model page (e.g. `/models/anthropic/claude-opus-5.5`).

2. **Read the `Documented` bar.** Near the top, a percentage tells you how many of the model's reported scores **disclose every setup item that applies to them**, which is what a re-run needs. The rest leave at least one item undisclosed, such as decoding, output length or the harness version. (This is the model-level *Reproducibility* read; it's not about completed benchmark cards.) A low number here is common, and that's deliberate.

3. **Check "Who reported its results".** A bar next to it splits results into **lab's own** (first-party: the developer's own numbers), **third party** (independent) and other. This is your fastest read on how independent the evidence is.

4. **Read "Reported metrics".** Each benchmark is one row, shown leaderboard-style with the model's score and its rank against peer models. When sources report different scores for a benchmark, the row shows their range.

5. **Expand a row.** Expand a row to see each source's score, its generation settings, and the per-result **flags** showing which signals each result trips. That's the spread and provenance behind the summary number.

   > 🖼️ **Screenshot — `model-reported-metrics.png`**
   > *What to capture:* A Reported metrics row expanded to show each source's score, settings, and per-result flags.

6. **Note the date.** The corpus is versioned, so numbers change between snapshots. Cite the date with any figure so others can find exactly what you saw.

---

## Browsing evaluations

The **Benchmarks** tab is the benchmark-first view. Benchmarks are tagged by category; filter by interaction style (agent / non-agent) or by category to narrow the list.

> 🖼️ **Screenshot — `benchmarks-index.png`**
> *What to capture:* The Benchmarks index, with benchmarks and their categories.

### Walk through one evaluation

Click a benchmark to open its own page. The header at the top says what it measures and how to read it, and names the sources that report it. **Benchmark card** opens its documentation (goal, limitations, known issues, dataset, methodology). Below, **At a glance** names the leading model and **Metric & signals** gives the benchmark's reading on each of the five signals, each with a **How is this calculated?** panel.

> 🖼️ **Screenshot — `benchmark-header.png`**
> *What to capture:* The top of a benchmark's page, showing the header, "At a glance" and the two charts.

Scroll to the **Leaderboard**: every model with a reported result on this benchmark, ranked, with the evaluator and the source. By default each source is listed separately; **Combine** switches to the best reported score or the mean of sources. It's the benchmark-centric mirror of the Reported metrics on a model page.

> 🖼️ **Screenshot — `benchmark-leaderboard.png`**
> *What to capture:* The Leaderboard on a benchmark's page.

Two charts sit above the leaderboard. **How models score** shows how all the reported scores are spread across models; **Best score over time** traces the best score over time, showing how the state of the art on this benchmark has advanced as newer models were released.

---

## Three things to remember

- **A score is a claim, not a fact.** Read the signals before trusting the number.
- **First-party ≠ third-party.** Always check who produced a result.
- **Cite the date.** The corpus is versioned; numbers change.

---

## Support this effort

Evaluation Cards is a community effort from the EvalEval Coalition, and it gets more useful the more people use, report to, and cite it. If it helps your work, please [cite our paper](/about#how-to-cite) and share it with colleagues. Every role has a concrete way to pitch in: **model developers** can report their evaluations, **evaluation developers** can upload their benchmarks, **researchers and policymakers** can cite and share the work, and **anyone** can flag a correction. See [how to contribute](/about#how-to-contribute) for the details.

---

➡️ **Next:** pick the guide for your role: [Evaluation researchers](evaluation-researchers.md) · [Policymakers](policymakers.md) · [General public](general-public.md) · [Journalists](journalists.md).
