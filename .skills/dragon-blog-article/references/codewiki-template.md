# CodeWiki article templates

Use these as adaptable shapes. Remove empty sections and rename headings to fit
the repository.

## Frontmatter

```yaml
---
title: "Project architecture overview"
source:
  project: "Project"
  type: "CodeWiki"
  url: "https://github.com/owner/project"
origin: original
date: "2026-12-05T12:00:00+08:00"
category: [Domain, Project]
contentType: "CodeWiki"
tags: ["Architecture", "Runtime"]
description: "System boundary, key modules, runtime flow, and extension points."
readingTime: "25 min"
aiModel: "Actual model used"
featured: false
---
```

The opening block should lock the baseline:

```markdown
> **版本** v1.2.0 · **基线** [abc1234](commit-url), 2026-11-20 · **协议** Apache-2.0 · **语言** C++ / Python
```

## Single-article structure

```markdown
## 1. 系统概览

Problem boundary, inputs, outputs, users, and a concise architecture diagram.

## 2. 代码地图

Repository tree and a module table with responsibilities and evidence paths.

## 3. 启动与配置

Entry points, configuration precedence, registration, and initialized state.

## 4. 核心运行路径

One end-to-end request/command path with real symbols and a flow diagram.

## 5. 数据与状态

Representations, ownership, mutation, persistence, caching, and cleanup.

## 6. 并发与调度

Threads, async boundaries, queues, locks, streams, backpressure, and ordering.

## 7. 模块深读

The mechanisms that cannot be understood from the overview alone.

## 8. 扩展点与兼容性

Interfaces, registries, plugins, version boundaries, and stable contracts.

## 9. 错误处理与可观测性

Failure propagation, retries, logs, metrics, tracing, and operational signals.

## 10. 测试与验证

Representative unit/integration tests, benchmarks, and what they demonstrate.

## 11. 设计权衡

Benefits, costs, constraints, and plausible alternatives supported by evidence.

## 12. 总结

The smallest coherent mental model of the system.
```

## Series overview

`00-overview.md` should contain:

- scope and exact baseline;
- architecture diagram;
- module map with links to sibling articles;
- main runtime/data flow;
- shared terminology and state ownership;
- reading order and the boundary of the analysis.

Link siblings with their actual route:

```markdown
- [Scheduler and queueing](/articles/<category-path>/<series-slug>/01-scheduler)
```

## Module article

Each module article should answer:

1. What responsibility and contract does the module own?
2. Which real symbols are its entry points?
3. What state and resources does it own?
4. What calls it, and what does it call?
5. What is the representative control/data path?
6. How does it handle concurrency, errors, and cleanup?
7. Which tests demonstrate its contract?
8. Which tradeoffs or extension points matter?

Start with a link back to the overview and finish with links to the next useful
module, using `/articles/<category-path>/<series-slug>/<file-stem>`.

## Diagram placement

Store series diagrams under one stable directory, for example:

```text
public/images/<category-path>/<series-slug>/architecture.svg
public/images/<category-path>/<series-slug>/request-flow.svg
```

Reference them as:

```markdown
![Project architecture](/images/<category-path>/<series-slug>/architecture.svg)
```
