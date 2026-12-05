# PR, commit, and Issue articles

Use this workflow for a concrete code change. The article is an original
technical interpretation, so use `origin: original`.

## Establish the change

Collect primary evidence before outlining:

- repository, PR/Issue/commit URL, number or hash, author, merge state and date;
- base and head revisions;
- changed files and full diff;
- linked issue, discussion, tests, benchmarks, and release version when known;
- whether the author of this blog owns the change.

Use the exact merged commit when possible. If the PR is still open, say so and
record the revision inspected. Do not infer the final code from a discussion
snippet.

## Classification and filename

- The blog owner's own PR/commit: `contentType: "Contributions"`.
- A change being analyzed but not authored by the blog owner:
  `contentType: "PRs"`.
- Filename: `<project>-<type>-<id>-<short-topic>.md`, lowercase kebab-case.

Choose `source.prType` from the behavior of the change:

| Value | Meaning |
| --- | --- |
| `feat` | new user-visible or platform capability |
| `fix` | corrects incorrect behavior |
| `perf` | performance-focused change with evidence |
| `enhancement` | improves an existing capability without fitting the others |
| `refactor` | internal restructuring intended to preserve behavior |

## Frontmatter

```yaml
---
title: "Title without the generated project/PR prefix"
source:
  project: "SGLang"
  type: "PR"
  id: "23274"
  url: "https://github.com/sgl-project/sglang/pull/23274"
  prType: "feat"
origin: original
date: "2026-12-05T12:00:00+08:00"
category: [AI, Inference, SGLang]
contentType: "Contributions"
tags: ["Diffusion", "Tensor Parallelism"]
description: "Concrete problem, implementation, and outcome."
readingTime: "15 min"
aiModel: "Actual model used"
featured: false
---
```

The UI renders the source prefix and PR type from `source`; do not repeat them
inside `title`.

## Evidence line

When the data is available, begin with:

```markdown
> **PR** [#23274](url) · **Issue** [#123](url) · **commit** [abc1234](url) · **首发版本** v0.5.18 · **变更行数** +1641/-80 · **合并时间** 2026-08-13
```

Use `-` for an unavailable field. Do not invent a release or derive line counts
from an incomplete patch.

## Recommended structure

Adapt this structure to the change; omit sections that would be empty.

1. `## 背景` — old behavior, trigger, constraints, and linked issue.
2. `## 变更概览` — changed files and their roles.
3. `## 核心实现` — control flow, data flow, and important symbols.
4. `## 关键设计` — why the chosen implementation satisfies constraints.
5. `## 兼容性与边界` — API, state, concurrency, devices, versions.
6. `## 测试与验证` — exact tests, benchmarks, and outcomes.
7. `## Review 与后续` — material review decisions and remaining work.
8. `## 总结` — the causal chain from problem to result.

Quote only the relevant changed code. For each snippet, name its real path and
explain where it sits in the call path. A diagram is useful when the change
crosses modules or transforms data through several stages.

## Source verification after drafting

Fetch the actual change again and audit the article independently of the draft:

1. Every file path and symbol exists at the inspected revision.
2. The described call order matches callers and callees.
3. Configuration defaults, tensor shapes, types, return values, and error paths
   match the code.
4. Tests cited by the article actually exercise the claimed behavior.
5. Performance numbers preserve hardware, workload, baseline, unit, and run
   conditions.
6. Review comments are not presented as implemented behavior unless the final
   diff contains the change.

Correct the article before validation when any claim fails this audit.

## Cross-article links

Search `src/content/articles/` for the same project, component, issue, or method.
If this change fixes or extends an earlier article, add a meaningful internal
link in both articles only when updating the earlier article is within the
user's requested scope. Use `/articles/<category-path>/<slug>` paths.

## Validation

```bash
node .skills/dragon-blog-article/scripts/check-article.mjs \
  src/content/articles/<category-path>/<slug>.md
npm run build
```
