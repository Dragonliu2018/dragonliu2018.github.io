# Markdown and frontmatter

Use this guide for every article in Dragon's Blog.

## Location and route

Place a normal article at `src/content/articles/<category-path>/<slug>.md`, where
`slug` is lowercase kebab-case and `<category-path>` follows the frontmatter
`category` array. Its route is `/articles/<category-path>/<slug>`. A series may
add a directory after the category path. Encode spaces as `%20` in URLs.

Before choosing a category, inspect nearby articles and
`src/data/categories.ts`; reuse existing labels when possible.

## Supported frontmatter

The source of truth is `src/data/article-schema.ts`. A full example is:

```yaml
---
title: "Article title without an auto-generated source prefix"
source:
  project: "Project"
  type: "PR"
  id: "123"
  url: "https://github.com/owner/repo/pull/123"
  prType: "feat"
origin: original
date: "2026-12-05T12:00:00+08:00"
category: [AI, Inference, Project]
contentType: "Contributions"
tags: ["Runtime", "CUDA"]
description: "One concrete sentence describing the problem, method, and result."
readingTime: "12 min"
aiModel: "Actual model used"
featured: false
comments: false
---
```

Use the current Shanghai time rather than guessing it:

```bash
TZ=Asia/Shanghai date '+%Y-%m-%dT%H:%M:%S+08:00'
```

Supported values and rules:

- `origin`: `original`, `repost`, or `translation`.
- `source.prType`: `feat`, `perf`, `enhancement`, `fix`, or `refactor`.
- `source` accepts only `project`, `type`, `id`, `url`, and `prType`.
- `contentType` is the article-kind badge, commonly `Contributions`, `PRs`,
  `Papers`, `CodeWiki`, `Docs`, `Blogs`, or `Notes`.
- `featured` is an editorial flag, not a synonym for finished or reviewed.
- Omit `comments` to use the site default; set it to `false` only when needed.

Unsupported fields fail the build because the schema is strict. Never
add `layout`, `reviewed`, `draft`, `private`, `alsoCategories`, `source.pdf`,
`source.author`, or `source.site`.

## Body structure

- The layout renders the H1 from `title`; start the body at `##`.
- Put a compact evidence/source line before the first section when the source
  type benefits from it, then separate it from the body with `---`.
- Use `##` for main sections, `###` for subsections, and `####` sparingly.
- Put prose between adjacent headings. Each section must add evidence,
  explanation, a table, code, a formula, or a useful diagram.
- Use Markdown tables for comparisons and lists for genuinely parallel items.
- Use `$...$` for inline math and multiline `$$` blocks for display math.
- Add `## 相关阅读` only when there are real internal connections. Link with
  `/articles/<category-path>/<slug>` and state the relationship rather than listing titles.

## Code blocks

Always specify a language. Add a title when it supplies a path or meaningful
purpose:

````markdown
```cpp title="src/runtime/worker.cpp"
Status Worker::run() { /* ... */ }
```
````

Quote only the source needed to support the explanation. Keep omitted regions
explicit and do not silently rewrite code in a way that changes its behavior.

## Images

Store images at:

```text
public/images/<category-path>/<slug>/<semantic-name>.(png|jpg|webp|svg)
```

Reference them from Markdown with the root-site path:

```markdown
![Architecture and data flow](/images/<category-path>/<slug>/architecture.svg)
```

Do not use `/vibe-reading`, a jsDelivr URL, or a remote image URL. Download or
generate the asset, verify it visually, and keep only images referenced by the
article. The image alt becomes the visible figure caption for standalone
images; do not repeat the caption in a separate paragraph. Use an empty alt for
purely decorative images.

For downloaded raster images, verify the real format, dimensions, integrity,
and duplicates. Prefer semantic filenames over source CDN hashes.

## Final checks

Run:

```bash
node .skills/dragon-blog-article/scripts/check-article.mjs src/content/articles/<category-path>/<slug>.md
npm run build
```

Then inspect the article route, table of contents, images, formulas, code-block
controls, source link, sidebar highlight, and mobile layout when applicable.
