---
name: dragon-blog-article
description: >
  Write or migrate public Markdown articles for Dragon's Blog
  (Dragonliu2018/dragonliu2018.github.io) from code repositories, PRs,
  academic papers, technical documents, or existing articles. Use when the
  user asks to write, translate, repost, validate, or publish a blog article
  in this repository. This skill does not create HTML articles, private
  articles, or locally hosted paper PDFs.
---

# Dragon's Blog Article

Produce a publishable Markdown article that matches this repository's content
schema, routes, assets, and visual components. Preserve the user's requested
scope and authorship classification.

## Choose the workflow

Read only the references needed for the request:

| Source | Read |
| --- | --- |
| PR, commit, Issue, RFC | [markdown-pr.md](references/markdown-pr.md) and [markdown-style.md](references/markdown-style.md) |
| Repository internals / CodeWiki | [codewiki-workflow.md](references/codewiki-workflow.md), [codewiki-template.md](references/codewiki-template.md), and [markdown-style.md](references/markdown-style.md) |
| Academic paper | [paper-workflow.md](references/paper-workflow.md) and [markdown-style.md](references/markdown-style.md) |
| Repost or translation | [markdown-repost.md](references/markdown-repost.md) and [markdown-style.md](references/markdown-style.md) |
| Literature, cinema, or history note | [literary-style.md](references/literary-style.md) and [markdown-style.md](references/markdown-style.md) |

For a new SVG diagram, also read [svg-design.md](references/svg-design.md).
Use [content-guide.md](references/content-guide.md) when choosing depth,
evidence, or related articles.

## Repository invariants

- Articles are public Markdown under `src/content/articles/`. HTML articles
  and private/local-only article flows are unsupported.
- Place articles under `src/content/articles/<category-path>/<slug>.md`, where
  `<category-path>` follows the frontmatter `category` array in order. A series
  may add a directory after the category path.
- Store article images beside the Markdown file in `<slug>/` and reference them
  as `./<slug>/<file>`. Astro generates intrinsic dimensions, responsive
  sources, and optimized output during the build.
- Do not copy a paper PDF into the repository or add `source.pdf`. Link to the
  canonical online paper, such as its arXiv abstract page.
- Frontmatter is strict. Do not add fields absent from
  `src/data/article-schema.ts`; in particular, do not add `reviewed`, `draft`,
  `private`, `alsoCategories`, `author`, `site`, or `source.pdf`.
- Classify `origin` as `original`, `repost`, or `translation`. The UI derives
  the corresponding badge from this field.
- Set `featured: true` only when the user explicitly chooses the article as
  featured or the repository already establishes that editorial decision.

## Workflow

1. Inspect `src/data/article-schema.ts`, nearby articles, and the existing
   category tree before choosing metadata. Reuse established category names.
2. Read the source material from primary sources. For code work, inspect the
   exact revision or diff discussed by the article. For papers, read the full
   paper rather than relying on the abstract.
3. Write the article and any local images. Use real symbols, paths, revisions,
   measurements, and citations; do not infer unsupported implementation facts.
4. For PR or commit articles, fetch the source change again after drafting and
   verify every claimed file, symbol, behavior, and number against it.
5. Run the focused validator:

   ```bash
   node .skills/dragon-blog-article/scripts/check-article.mjs <article.md>
   ```

6. Run `npm run build` and inspect the rendered article at the local site when
   layout, images, formulas, or diagrams changed.
7. Commit only when the user asks. Use the precise staging helper so unrelated
   work remains untouched:

   ```bash
   bash .skills/dragon-blog-article/scripts/commit-article.sh <slug>
   ```

   The helper validates, builds, and commits the article plus its image
   directory. It does not push. Its default title is `blog: add <slug>` for new
   articles; for revisions, pass an explicit title such as `blog: update <slug>`
   as the second argument. Follow the commit convention in `README.md`.

## Writing quality

- Write the body in Chinese unless the user requests another language.
- Preserve project names, APIs, symbols, file paths, and commands in their
  original spelling.
- Explain mechanisms through evidence and causal relationships. Avoid generic
  praise, invented APIs, and sections that only restate headings.
- Give fenced code blocks a language; add `title="path/or-purpose"` when a
  meaningful path or purpose exists.
- Use diagrams only when they clarify architecture, control flow, data flow,
  or a comparison that prose cannot express as clearly.
