# Dragon's Blog

个人技术博客，记录 LLM、推理系统、数据库与 C++ 等方向的探索、思考与实践。

**[在线阅读博客](https://dragonliu2018.github.io/)**

## 浏览文章

可以从侧边栏按分类进入文章，也可以在首页切换列表、精选、类型、Tag 和时间线视图。站内搜索支持全文检索；文章页提供目录，并在有引用时显示“引用本文”的文章。

## 系统架构

博客分为内容生产和站点构建两部分。内容生产以 [dragon-blog-article skill](.skills/dragon-blog-article/SKILL.md) 编写和整理文章为主，必要时人工补充、审阅和修改。站点使用 Astro 构建静态页面，以 TypeScript 和 CSS 实现界面交互与样式，并通过 Pagefind 提供全文搜索，最终部署到 GitHub Pages。

| 目录 | 职责 |
| --- | --- |
| `.skills/dragon-blog-article/` | 按来源提供文章写作流程、内容规范和单篇校验工具 |
| `src/content/articles/` | 按分类存放文章及其图片等资源 |
| `src/data/` | 加载并校验文章元数据，生成文章列表、分类树、分页和引用关系 |
| `src/pages/` | 定义首页、聚合页、分类页和文章页的静态路由 |
| `src/layouts/`、`src/components/` | 组织全站布局和页面组件 |
| `src/styles/`、`src/scripts/` | 负责样式与浏览器端交互 |
| `scripts/` | 提供构建处理、开发搜索和校验脚本 |

skill 根据来源材料在文章目录编写 Markdown 和配图，必要时人工修订，并运行单篇校验。构建时，文章的 frontmatter 和目录路径再次经过校验，再生成各视图使用的数据和静态页面；`npm run build` 随后为页面建立 Pagefind 索引。推送到 `main` 后，GitHub Actions 运行完整检查并部署 `dist/`。

## 本地开发

需要 Node.js 22.12.0 或更高版本。

```bash
npm ci
npm run dev
```

默认访问 `http://localhost:4321/`。使用 4322 端口时运行 `npm run dev -- --port 4322`。开发模式会索引当前文章，保存 Markdown 后自动更新搜索结果。

## 编写文章

写作、迁移或翻译文章时，主要使用仓库的 [dragon-blog-article skill](.skills/dragon-blog-article/SKILL.md)。它按 PR、论文、转载等来源提供写作流程，并规定元数据、分类路径、图片和校验要求。人工修改用于必要的补充和修订，同样遵循这些规范。

文章使用 Markdown，放在 `src/content/articles/` 下。文件路径按分类层级组织，必须与 frontmatter 中的 `category` 一致。例如现有的 SGLang 文章：

```text
src/content/articles/AI/Inference/SGLang/
├── sglang-pr-23274-support-longcat-image.md
└── sglang-pr-23274-support-longcat-image/
    └── pipeline-architecture.svg
```

这篇文章的 `category` 是 `[AI, Inference, SGLang]`，页面地址是 `/articles/AI/Inference/SGLang/sglang-pr-23274-support-longcat-image/`。新文章也按相同规则命名；文章列表和分类树会从 Markdown 自动生成。frontmatter 的完整写法可参考[这篇文章](src/content/articles/AI/Inference/SGLang/sglang-pr-23274-support-longcat-image.md)。

图片放在 Markdown 同级、与文章同名的目录中，并使用相对路径引用，例如 `![架构图](./sglang-pr-23274-support-longcat-image/pipeline-architecture.svg)`。构建时，Astro 会优化本地位图并生成响应式尺寸。站内文章链接使用 `/articles/...` 路径。

完成文章后，先按 skill 运行单篇校验，再进行下文的发布前检查。例如：

```bash
bash .skills/dragon-blog-article/scripts/check-article.sh src/content/articles/AI/Inference/SGLang/sglang-pr-23274-support-longcat-image.md
```

## 发布前检查

提交或部署前运行完整检查，包括测试、类型与文章校验、构建和站内链接检查：

```bash
npm run check
```

需要单独生成站点或预览生产构建时，可以运行：

```bash
npm run build
npm run preview
```

## 提交规范

提交标题使用英文 `<type>: <verb> <object>`，用动词原形说明本次改动。`type` 根据内容选择：`feat`（功能）、`fix`（修复）、`blog`（文章）、`docs`（文档）、`refactor`（重构）、`style`（样式）、`test`（测试）或 `chore`（维护）。例如：

```text
docs: clarify blog architecture
fix: prevent article horizontal overflow
blog: add longcat-image-technical-report
```

简单改动只需标题；复杂改动在标题后空一行，再用正文说明修改原因、关键做法和验证结果。正文不要重复标题或罗列文件名。

[文章提交脚本](.skills/dragon-blog-article/scripts/commit-article.sh) 默认使用 `blog: add <slug>`；修改已有文章时，显式传入 `blog: update <slug>` 等准确的提交标题。

## 部署

推送到 `main` 后，[GitHub Actions](.github/workflows/deploy.yml) 会运行检查并部署到 GitHub Pages；也可以在 Actions 页面手动触发部署。
