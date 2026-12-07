import Link from "next/link"

const linkCls = "text-[color:var(--fg)] underline underline-offset-2 hover:text-[color:var(--accent)]"
const EEE_SITE = "https://evalevalai.com/every_eval_ever/"
const EEE_ISSUES = "https://github.com/evaleval/every_eval_ever/issues"
const GH_ISSUES = "https://github.com/evaleval/eval-cards/issues"
const ROADMAP = "https://changemap.co/evaleval/evalcards/"

/**
 * The "How to contribute" body — concise, borderless two-column list by role.
 */
export function ContributeSection() {
  return (
    <div className="grid gap-x-10 gap-y-7 border-t border-[color:var(--border-soft)] pt-5 sm:grid-cols-2">
      <div>
        <h3 className="mb-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[color:var(--fg-subtle)]">
          Model developers
        </h3>
        <ul className="m-0 list-disc space-y-2 pl-4 text-[13.5px] leading-[1.6] text-[color:var(--fg-muted)] marker:text-[color:var(--fg-subtle)]">
          <li>
            Submit evaluation results to{" "}
            <a href={EEE_SITE} target="_blank" rel="noreferrer" className={linkCls}>
              Every Eval Ever
            </a>{" "}
            or{" "}
            <a
              href="https://huggingface.co/blog/eee-community-evals"
              target="_blank"
              rel="noreferrer"
              className={linkCls}
            >
              cross-post to Hugging Face
            </a>
            .
          </li>
          <li>
            Include decoding, output length, harness version, and reasoning/tool settings to raise
            reproducibility.
          </li>
          <li>
            Flag wrong or missing scores in the{" "}
            <a href={GH_ISSUES} target="_blank" rel="noreferrer" className={linkCls}>
              Eval Cards issue tracker
            </a>
            .
          </li>
        </ul>
      </div>

      <div>
        <h3 className="mb-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[color:var(--fg-subtle)]">
          Benchmark &amp; eval authors
        </h3>
        <ul className="m-0 list-disc space-y-2 pl-4 text-[13.5px] leading-[1.6] text-[color:var(--fg-muted)] marker:text-[color:var(--fg-subtle)]">
          <li>
            Upload benchmark results to{" "}
            <a href={EEE_SITE} target="_blank" rel="noreferrer" className={linkCls}>
              Every Eval Ever
            </a>{" "}
            and{" "}
            <Link href="/help/get-verified" className={linkCls}>
              get verified
            </Link>{" "}
            as a submitter.
          </li>
          <li>
            Document goals, scoring rubrics, and limitations to improve{" "}
            <Link href="/help/how-signals-are-computed" className={linkCls}>
              completeness
            </Link>
            .
          </li>
          <li>
            Report schema or data issues on the{" "}
            <a href={EEE_ISSUES} target="_blank" rel="noreferrer" className={linkCls}>
              EEE issue tracker
            </a>
            .
          </li>
        </ul>
      </div>

      <div>
        <h3 className="mb-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[color:var(--fg-subtle)]">
          Researchers
        </h3>
        <ul className="m-0 list-disc space-y-2 pl-4 text-[13.5px] leading-[1.6] text-[color:var(--fg-muted)] marker:text-[color:var(--fg-subtle)]">
          <li>
            Contribute independent third-party runs to{" "}
            <a href={EEE_SITE} target="_blank" rel="noreferrer" className={linkCls}>
              Every Eval Ever
            </a>
            .
          </li>
          <li>
            Flag discrepancies or methodology issues on GitHub, and{" "}
            <Link href="/about#how-to-cite" className={linkCls}>
              cite the paper
            </Link>{" "}
            when using the data.
          </li>
        </ul>
      </div>

      <div>
        <h3 className="mb-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[color:var(--fg-subtle)]">
          Policy &amp; reporting
        </h3>
        <ul className="m-0 list-disc space-y-2 pl-4 text-[13.5px] leading-[1.6] text-[color:var(--fg-muted)] marker:text-[color:var(--fg-subtle)]">
          <li>
            Check provenance, saturation, and setup disclosure before quoting headline scores.
          </li>
          <li>
            Request missing coverage or views on the{" "}
            <a href={ROADMAP} target="_blank" rel="noreferrer" className={linkCls}>
              public roadmap
            </a>{" "}
            or{" "}
            <Link href="/about#feedback" className={linkCls}>
              feedback form
            </Link>
            .
          </li>
        </ul>
      </div>
    </div>
  )
}
