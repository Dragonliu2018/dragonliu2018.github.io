# Dragon Blog

Dragonliu2018 的个人技术博客，基于 [vibe-reading](https://github.com/Dragonliu2018/vibe-reading) 独立演进。

站点网址：**https://dragonliu2018.github.io/**。

## 与 vibe-reading 的关系

- 从 `vibe-reading` 提交 `59c24a4` 复制，保留 Git 历史、公开文章和现有阅读功能；此后两个代码仓库分别提交、分别部署，不自动同步。
- 新仓库为 `Dragonliu2018/dragonliu2018.github.io`，站点部署在 `/`；原站继续使用 `/vibe-reading/`。
- 页面品牌为 **Dragon Blog**，源码链接指向新仓库，浏览器存储和 Service Worker 缓存使用独立名称。
- 图片和论文仍使用 `vibe-reading-images`、`vibe-reading-papers` 公共子模块。子模块固定提交，生产图片 CDN 仍跟随图片仓库的 `main`。这些资源尚未拆为独立仓库，修改和推送子模块会影响共享资源。
- 不包含本地 Corvus 私有文章。公开构建仍执行私有内容泄漏检查。
- Giscus 评论默认关闭，避免复用原站的讨论。新仓库安装 Giscus 并开启 Discussions 后，在 `public/giscus-loader.js` 填入新仓库的 `REPO_ID` 和 `CATEGORY_ID`。
- 写作 skill 改为 `.skills/dragon-blog-article/`，避免覆盖原站同名 skill。

## 本地运行

需要 Node.js >= 22.12.0。

```bash
git submodule update --init
npm install
npm run dev
```

访问 `http://localhost:4321/`。和原站同时开发时，可使用 `npm run dev -- --port 4322`。

```bash
npm run build     # 生成 dist/、搜索索引，并检查私有内容
npm run preview   # 预览生产构建
```

## 发布文章

公开 Markdown 放在 `src/pages/articles/_md/`，支持分类子目录。文章元数据从 frontmatter 自动读取，无需手动维护文章列表：

```markdown
---
title: 我的第一篇博客
date: '2026-12-02T12:00:00+08:00'
category: [Notes]
tags: [随笔]
description: 这篇文章的简介。
---

这里开始写正文。
```

例如 `src/pages/articles/_md/Notes/hello.md` 对应 `/articles/Notes/hello`。HTML 文章放在 `src/pages/articles/html/`，沿用现有 `article:*` 元数据格式。

本站链接使用 `/articles/...`、`/images/...`、`/papers/...`，不加 `/vibe-reading` 前缀。新增不需要共享的静态资源可放在 `public/blog-assets/` 并通过 `/blog-assets/...` 引用，直接随本仓库提交。

## 首次部署

1. 在 Dragonliu2018 账号下创建空的公开仓库 `dragonliu2018.github.io`。
2. 将本地 `main` 推送至新仓库：`git push -u origin main`。
3. 在仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
4. 在 Actions 页面手动运行 **Deploy to GitHub Pages**，或推送后续提交。

工作流只在新仓库的 `main` 推送或手动触发时执行。GitHub Pages 启用后，站点地址为 https://dragonliu2018.github.io/。
