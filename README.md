# Dragon's Blog

Dragonliu2018 的个人技术博客，基于 Astro 构建。

站点网址：**https://dragonliu2018.github.io/**。

## 项目结构

- 文章按分类组保存在 `src/content/articles/<分类路径>/`，发布地址为 `/articles/<分类路径>/<文章名>`。
- 文章图片保存在 `public/images/<分类路径>/<文章名>/`，通过 `/images/<分类路径>/<文章名>/<文件名>` 引用。
- Giscus 评论将在此仓库启用 Discussions 并配置 `public/giscus-loader.js` 中的 `REPO_ID` 和 `CATEGORY_ID` 后显示。

## 本地运行

需要 Node.js >= 22.12.0。

```bash
npm ci
npm run dev
```

默认访问 `http://localhost:4321/`。如需使用 4322 端口，运行 `npm run dev -- --port 4322`。

```bash
npm run build     # 生成 dist/ 和搜索索引
npm run preview   # 预览生产构建
```

## 发布文章

公开 Markdown 的目录顺序与 frontmatter 的 `category` 一致。文章元数据从 frontmatter 自动读取，无需手动维护文章列表：

```markdown
---
title: 我的第一篇博客
origin: original
date: '2026-12-02T12:00:00+08:00'
category: [Notes]
tags: [随笔]
description: 这篇文章的简介。
---

这里开始写正文。
```

`origin` 支持 `original`（原创）、`repost`（转载）和 `translation`（翻译）；省略时按原创处理。

例如 `category: [Notes]` 对应 `src/content/articles/Notes/hello.md` 和 `/articles/Notes/hello`。文章只支持 Markdown。

站内文章和图片链接分别使用 `/articles/...`、`/images/...`。

## 部署

推送到 `main` 后，`.github/workflows/deploy.yml` 会构建并部署到 GitHub Pages。也可以在 Actions 页面手动运行 **Deploy to GitHub Pages**。
