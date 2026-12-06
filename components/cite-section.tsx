import { CiteBlock } from "@/components/cite-block"

export const PAPER_URL = "https://arxiv.org/abs/2606.09809"
export const PAPER_VENUE_URL = "https://openreview.net/forum?id=jGvGY7wh7Q"
export const PAPER_BIBTEX = `@inproceedings{
ghosh2026evaluation,
title={{EVALUATION} {CARDS}: An Interpretive Layer for {AI} Evaluation Reporting},
author={Avijit Ghosh and Anka Reuel and Wm. Matthew Kennedy and Jenny Chim and Yilin Huang and Srishti Yadav and Anastassia Kornilova and Damian Stachura and Kevin Klyman and Jennifer Mickel and Felix Friedrich and Max Lamparth and Jan Batzner and Anoop Mishra and Jeba Sania and Eliya Habba and Nathan Heath and Shalaleh Rismani and Usman Gohar and Andrea Loehr and David Manheim and Ruchira Dhar and Sree Harsha Nelaturu and Aarush Sinha and Leshem Choshen and Yixiong Hao and Yanan Long and Andrew Tran and Drishti Sharma and Ishan Khire and Amit Saha and Subramanyam Sahoo and Michael Hardy and Michael Alexander Riegler and Kabir Manghnani and Michelle Lin and Yanan Jiang and Asaf Yehudai and Nuno Moniz and Yacine Jernite and Zeerak Talat and Stella Biderman and Mubashara Akhtar and Jessica Ji and Aris Hofmann and Mykel Kochenderfer and Sanmi Koyejo and Irene Solaiman},
booktitle={The Fortieth Annual Conference on Neural Information Processing Systems Evaluations and Datasets Track},
year={2026},
url={${PAPER_VENUE_URL}}
}`

export const EEE_BIBTEX = `@misc{evaleval2026everyevalever,
  title   = {Every Eval Ever: Toward a Common Language for AI Eval Reporting},
  author  = {Jan Batzner and Leshem Choshen and Avijit Ghosh and Sree Harsha Nelaturu and Anastassia Kornilova and Damian Stachura and Yifan Mai and Asaf Yehudai and Anka Reuel and Irene Solaiman and Stella Biderman},
  year    = {2026},
  month   = {February},
  url     = {https://evalevalai.com/infrastructure/2026/02/17/everyevalever-launch/},
  note    = {Blog Post, EvalEval Coalition}
}`

/**
 * The "How to cite" body — share note, reference, copy-pasteable BibTeX. Shared
 * by the About and Help pages so the citation stays in one place.
 */
export function CiteSection() {
  return (
    <>
      <p className="ins-note">
        If you find this effort useful, please consider citing our paper and sharing our work on
        socials.
      </p>
      <div className="ee-card mb-5">
        <div className="ee-card-kicker">Reference</div>
        <p className="m-0 max-w-[76ch] text-[14px] leading-[1.68] text-[color:var(--fg)]">
          Ghosh, A., Reuel, A., Kennedy, W. M., Chim, J., et al. (2026). Evaluation Cards: An
          Interpretive Layer for AI Evaluation Reporting.{" "}
          <a
            href={PAPER_VENUE_URL}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2 hover:text-[color:var(--accent)]"
          >
            NeurIPS 2026 Evaluations and Datasets Track
          </a>
          .
        </p>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="min-w-0">
          <CiteBlock bibtex={PAPER_BIBTEX} label="BibTeX · Evaluation Cards" />
        </div>
        <div className="min-w-0">
          <CiteBlock bibtex={EEE_BIBTEX} label="BibTeX · Every Eval Ever" />
          <p className="mt-3 text-[13px] leading-[1.6] text-[color:var(--fg-muted)]">
            <a
              href="https://evalevalai.com/every_eval_ever/"
              target="_blank"
              rel="noreferrer"
              className="text-[color:var(--fg)] underline underline-offset-2 hover:text-[color:var(--accent)]"
            >
              Every Eval Ever
            </a>{" "}
            (EEE) is a sister{" "}
            <a
              href="https://evalevalai.com/"
              target="_blank"
              rel="noreferrer"
              className="text-[color:var(--fg)] underline underline-offset-2 hover:text-[color:var(--accent)]"
            >
              EvalEval
            </a>{" "}
            project and one of the data sources that powers Evaluation Cards.
          </p>
        </div>
      </div>
    </>
  )
}
