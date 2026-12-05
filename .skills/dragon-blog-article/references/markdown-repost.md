# Reposts and translations

Use this workflow when the user asks to reproduce or translate an existing
article. Preserve provenance and the source's meaning.

## Choose the origin

- `origin: repost`: the body remains in the source language and follows the
  source closely.
- `origin: translation`: the body is translated into another language.
- Do not label a rewritten analysis as a repost. If substantial original
  interpretation is requested, use `origin: original` and cite the source.

## Capture the source

Collect the canonical URL, exact title, author, publication date, publisher or
site, headings, prose, code, tables, lists, quotes, captions, and image URLs.
Use a browser for client-rendered pages. Remove navigation, comments, ads,
recommendation widgets, QR codes, and other material outside the article.

For difficult pages, inspect the article DOM after it renders. Download images
one at a time with the source page as referer, then verify their actual format,
dimensions, and completeness. Use a browser screenshot only for a canvas or
interactive visual that has no retrievable source asset.

Do not include instructions for bypassing authentication, access controls, or
publisher restrictions. If the complete source cannot be accessed, stop rather
than fabricate missing sections.

## Faithfulness

Preserve the source's heading order, claims, examples, code, lists, tables, and
qualifications. Allowed presentation changes are:

- convert the source structure into Markdown;
- remove page chrome and unrelated promotional material;
- add code-fence languages and useful titles;
- localize images into the blog repository;
- mark a clear source typo with a footnote while retaining the original text;
- add provenance and relevant internal links.

Do not silently correct an argument, add conclusions, or summarize away
important caveats.

## Frontmatter

The strict `source` object cannot contain author or site fields. Put those in
the opening source line instead.

```yaml
---
title: "Exact source title"
source:
  project: "Project or publisher"
  type: "article"
  url: "https://canonical-source.example/article"
origin: repost
date: "2026-12-05T12:00:00+08:00"
category: [Domain, Topic, Official]
contentType: "Blogs"
tags: ["Topic"]
description: "A faithful one-sentence description."
readingTime: "12 min"
aiModel: "Actual model used"
featured: false
---
```

Use `contentType: "Docs"` for versioned official documentation when that is the
established taxonomy. Use `Blogs` for ordinary articles.

## Opening source line

For a repost:

```markdown
> **原文** [Exact title](url) · **作者** Name · **来源** Site · **原文发布** YYYY-MM-DD · **转载** YYYY-MM-DD
```

For a translation:

```markdown
> **原文** [Exact title](url) · **作者** Name · **来源** Site · **原文发布** YYYY-MM-DD · **翻译** YYYY-MM-DD
```

## Translation rules

- Keep technical names, APIs, paths, commands, and code unchanged.
- Translate meaning and qualifications, not word order.
- Use one stable Chinese term for each technical term; include the original
  term at first mention when helpful.
- Keep code blocks, images, and tables once rather than duplicating them.
- Preserve uncertainty and modality such as “may”, “can”, and “in our tests”.
- If the user requests bilingual output, place each translation directly after
  its source paragraph using a consistent format.

## Images and links

Store images in `public/images/<category-path>/<slug>/` and reference
`/images/<category-path>/<slug>/<file>`. Do not retain remote image URLs or the old
`/vibe-reading` prefix. Author and source links remain external canonical URLs.

At the end, add `## 相关阅读` only when real related posts exist in
`src/content/articles/`.

## Validation

```bash
node .skills/dragon-blog-article/scripts/check-article.mjs \
  src/content/articles/<category-path>/<slug>.md
npm run build
```
