# Evaluation Cards for Journalists

*How to source AI benchmark claims accurately, cite them defensibly, and avoid the common overclaiming traps.*

> **Prerequisite:** the [Quickstart](quickstart.md) (~6 min) covers the five signals.

---

## Why this is a reporting tool, not just a database

AI companies publish benchmark numbers constantly, often in launch posts engineered for headlines. Evaluation Cards lets you do three things fast:

1. **Verify** whether a claimed score is independently corroborated or self-reported.
2. **Contextualize** a number with how well-documented and comparable it actually is.
3. **Cite** a stable source instead of a marketing page.

The project's framing is useful for reporters: a published score is a **claim**, and an undisclosed detail is **a claim deliberately not made**. Your job is to report which is which.

> 🖼️ **Screenshot — `home-hero.png`**
> *What to capture:* The homepage with the corpus totals.

---

## The 3-minute fact-check

A company claims "Model X leads on benchmark Y." Before you repeat it:

**1. Find the model page.** Models → search.

> 🖼️ **Screenshot — `models-index.png`**
> *What to capture:* The Models index.

**2. Is the claim first-party or third-party?** Look at **"Who reported its results"** at the top of the page. If the impressive number is the company's *own* result with no independent corroboration, say so in your piece.

> 🖼️ **Screenshot — `model-header.png`**
> *What to capture:* The top of a model page, with the first-party vs third-party breakdown and the Documented bar.

**3. How documented is it?** The **`Documented`** bar tells you how much of the record is fully specified. A flashy score with weak documentation is a weak claim, worth a caveat.

**4. Is the comparison even valid?** The **Comparability** signal flags when sources reporting the same model on the "same" benchmark disagree, often because they used different splits, metrics, or units. "Beats the competition" headlines frequently fail this test.

**5. Was the relevant area tested at all?** Check **Reported metrics**. If a safety/robustness claim has no corresponding evaluation, the absence is your story.

> 🖼️ **Screenshot — `model-reported-metrics.png`**
> *What to capture:* The Reported metrics section.

---

## Finding who reported what (sourcing)

Every score is attributed to its source document and reporting organization. Use the **Benchmarks** page to open a benchmark and see which organizations reported results, and the model page's Reported metrics to see the source harness behind each number.

> 🖼️ **Screenshot — `benchmarks-index.png`**
> *What to capture:* The Benchmarks index.

> 🖼️ **Screenshot — `benchmark-leaderboard.png`**
> *What to capture:* A benchmark's leaderboard, with the evaluator and source for each row.

This lets you write "according to [organization], reported in [source]" rather than "the company says."

---

## Citing it correctly

- **Cite the date.** The corpus is versioned and not retroactively edited. Write: *"per Evaluation Cards, accessed [date]."*
- **Use the stable identifier.** Each model has an ID like `anthropic/claude-opus-4.7`. Link the page directly.
- **Attribute the evaluator,** not just the model: *"a third-party result reported by [org]"* vs *"the developer's own reported result."*
- **Quote the number with its context:** the split/metric and whether it's directly comparable.

---

## Overclaiming traps to avoid

| Trap | Better framing |
|---|---|
| "Model X is the best/safest." | "Model X reports the highest *self-reported* score on [benchmark]; there are no independent results for this in the corpus." |
| Reporting a blank as a failure. | A blank means *not reported*, not zero. Say "no evaluation was reported." |
| "Model A beats Model B." | Check Comparability first; different setups can make the comparison invalid. |
| Citing a launch blog as the source. | Cite the attributed evaluation + reporting organization + date. |
| Treating one snapshot as permanent. | Numbers change; date your claim. |

---

## A note on independence

The most defensible AI-performance reporting distinguishes the developer's own numbers from independent ones. The **"Who reported its results"** bar makes that distinction in one glance, and a category that is *entirely first-party* is exactly where a careful reporter adds "self-reported, not independently verified."

➡️ Related: [Policymakers](policymakers.md) (governance framing) · [General public](general-public.md) (plain-language explainer).
