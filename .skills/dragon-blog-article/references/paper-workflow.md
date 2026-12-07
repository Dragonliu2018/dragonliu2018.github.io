# Academic paper workflow

Use this workflow for an arXiv page, DOI/publisher page, or a local PDF supplied
for analysis. The published blog links to the canonical online paper and does
not host a PDF.

## 1. Establish the source

Collect the exact title, authors, publication or revision date, venue when
known, canonical URL, code/project URL, and paper identifier. Prefer an arXiv
abstract URL such as `https://arxiv.org/abs/2512.07584` over a local PDF path.

If the input is a local PDF, inspect the first page and references for a DOI or
arXiv identifier. Ask for a public canonical link only when it cannot be
derived reliably.

## 2. Read the full paper

Download to a temporary path when needed; never copy it into `public/`:

```bash
curl -sL "https://arxiv.org/pdf/<id>" -o "/tmp/<slug>.pdf"
python - <<'PY'
import fitz
doc = fitz.open('/tmp/<slug>.pdf')
for index, page in enumerate(doc):
    print(f'\n--- PAGE {index + 1} ---\n{page.get_text()}')
PY
```

Use a three-pass read: map the question and claims, trace the method and
evidence, then inspect equations, ablations, limitations, and appendices needed
to verify the main claims.

## 3. Plan the article

A strong default structure is:

1. `## 论文概览` — problem, method, results, contributions.
2. `## 问题与背景` — prior gap and why it matters.
3. `## 方法` — architecture, objective, or algorithm with equations.
4. `## 关键设计` — the decisions that make the method work.
5. `## 实验设置` — data, baselines, metrics, and protocol.
6. `## 实验结果` — main results and ablations with correct units.
7. `## 局限与风险` — author-stated and evidence-backed limitations.
8. `## 总结与启发` — supported implications and possible next work.

Adapt the headings to the paper rather than forcing empty sections.

## 4. Frontmatter and source line

Use the schema from `markdown-style.md`. A paper source typically looks like:

```yaml
source:
  project: "LongCat"
  type: "论文解读"
  url: "https://arxiv.org/abs/2512.07584"
origin: original
contentType: "Papers"
```

Do not add `source.pdf`. Put authors, venue, project link, and interpretation
date in a compact opening block:

```markdown
> **论文** [Original title](canonical-url) · **作者** Author et al. · **发表** Venue, YYYY-MM-DD · **项目** [Repository](url) · **解读** YYYY-MM-DD
```

## 5. Equations and figures

Use KaTeX syntax and define every symbol near its first use. Do not place
equations in code fences.

Extract only figures needed for the explanation. Save them under
the `<slug>/` directory beside the Markdown file. With PyMuPDF, crop the actual figure bounds,
excluding captions, page headers, footers, and neighboring prose; render at a
resolution that keeps labels readable. Open every extracted image and compare
it with the source page before using it.

After writing, ensure every retained image is referenced and every Markdown
image exists. Delete unused candidates.

## 6. Evidence audit

Before publishing, answer:

- What exact question and hypothesis does the paper test?
- Which parts are new relative to the named baselines?
- Do the experiments isolate the claimed contribution?
- Are comparisons made under compatible data, model size, compute, and metric
  definitions?
- Which conclusions are directly measured, and which are interpretation?
- What limitations or negative results constrain practical use?

Verify reported numbers against the relevant table or figure and preserve
direction, units, dataset split, and evaluation setting.
