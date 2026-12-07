# Content depth and evidence

Use this guide when deciding what the article must prove and how much detail it
needs.

## Source hierarchy

Prefer primary evidence:

1. Exact code, diff, commit, paper, specification, or official documentation.
2. Maintainer discussion, issue, benchmark protocol, or release note.
3. Secondary explanations only for context, clearly attributed.

Record the exact revision, version, date, or paper identifier when the source
can change. Distinguish what the source states from your inference.

## Useful article shapes

### Code change

Explain the old behavior, trigger, changed path, implementation mechanism,
tests or measurements, compatibility impact, and remaining limits. A reader
should be able to trace each central claim back to a file, symbol, or diff.

### Repository internals

Explain the system boundary, entry points, major modules, control flow, data
flow, state and concurrency, extension points, and operational tradeoffs. Split
into a series only when a single article would hide those relationships.

### Paper

Explain the question, prior gap, method, training or experimental design,
results, ablations, limitations, and practical implications. Preserve the
authors' distinction between measured results and hypotheses.

### Repost or translation

Preserve the source's claims and structure. Clearly mark provenance and the
translation/repost status. Do not silently convert it into an original article.

## Related articles

Search `src/content/articles/` by project, method, category, and tags. Add three
to five internal links only when they improve navigation. Describe the relation
with a compact label such as **前置背景**, **工程实现**, **后续修复**, **同方法**,
or **对照方案**. Do not manufacture a section when no relevant article exists.
