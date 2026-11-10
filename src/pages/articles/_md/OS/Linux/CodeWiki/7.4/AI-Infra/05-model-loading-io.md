---
source: { type: "源码解读", project: "Linux", url: "https://github.com/torvalds/linux" }
title: "模型加载：Page Cache、io_uring 与 NVMe"
date: "2026-11-10T12:05:00+08:00"
category: [OS, Linux, CodeWiki, "7.4", "AI Infra"]
alsoCategories: [[AI, Infra, Inference, Linux, CodeWiki, "7.4"]]
contentType: "CodeWiki"
tags: ["Linux", "模型加载", "Page Cache", "NVMe", "io_uring"]
description: "追踪模型权重从 open/mmap/read 经 VFS、page cache、blk-mq 到 NVMe 的冷启动路径，并比较 Direct I/O 与 io_uring。"
readingTime: "19 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> [← 专题总览](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/00-overview) · 源码基线：Linux `v7.4-rc2`

## 模型加载的两条主路径

### `read` 路径

```text
read/io_uring read
  → vfs_read / read_iter
  → filemap_read
  → page cache lookup
  ├── hit: copy/iterate cached folio
  └── miss: filemap_readahead/read_folio
            → filesystem
            → submit_bio
            → blk_mq_submit_bio
            → nvme_queue_rq
            → NVMe completion
```

### `mmap` 路径

```text
mmap(model)
  → do_mmap
  → 创建 VMA（尚未读取全部权重）
首次访问某页
  → handle_mm_fault
  → filemap_fault
  → page cache lookup/readahead
  → 必要时走 block/NVMe
```

`mmap` 成功不等于模型已驻留。它把 I/O 推迟到缺页时，因此启动阶段看起来很快，首个请求却可能承担 major fault，直接抬高 TTFT。

## Page Cache 的作用

同一个 inode 的文件页由 address_space/xarray 管理。多个进程或容器读取同一个底层文件时，可以共享 page cache；但 overlayfs 层、不同文件副本、加密/压缩格式和不同 mount namespace 可能改变共享效果。

page cache 带来三种行为：

- 热启动：权重页仍在内存，省去 NVMe I/O。
- read-ahead：顺序访问时提前读入后续 folio。
- 回收竞争：其他工作负载造成内存压力时，模型页可能被回收，下次请求重新 fault。

因此“模型文件大小小于主机内存”并不保证模型始终热驻留；memcg、全局回收、脏页和匿名 KV cache 都参与竞争。

## `read`、`mmap` 与 Direct I/O

| 方式 | 优势 | 风险/限制 | 适用场景 |
|---|---|---|---|
| buffered `read` | page cache、readahead 成熟 | 多一次 CPU copy 的可能性 | 普通加载、共享缓存 |
| `mmap` | 按需、可共享文件页 | fault 落入请求路径 | 大文件稀疏访问 |
| Direct I/O | 绕过 page cache、控制 buffer | 对齐、pin、文件系统限制 | 自管缓存、顺序批量加载 |
| DAX | 直接映射持久内存 | 特定硬件/文件系统、延迟不同 | PMEM/CXL 实验或专用部署 |

没有普遍最优选项。推理 runtime 若最终仍要把权重复制到 HBM，主机 page cache 可能既是有用的二级缓存，也可能是重复占用。

## io_uring 的位置

io_uring 优化提交/完成和批量操作，不会绕开 VFS、文件系统或 block layer。它适合：

- 并行读取多个 model shard。
- 注册文件和 buffer，减少重复查找与 pin。
- 把读取、网络和超时统一进 completion queue。
- 使用异步接口隐藏 CPU preprocessing 与 I/O。

SQPOLL 能减少系统调用，但需要常驻内核线程和 CPU 预算；低频模型加载不一定值得。

## blk-mq 与 NVMe

block 层将 bio 转为 request，并通过软件/硬件 queue 映射到 NVMe submission queue。影响冷启动的因素包括：

- queue depth 是否足够利用 SSD 并行度。
- shard 读取是否顺序、是否造成小随机 I/O。
- I/O scheduler、blk-cgroup 是否限速。
- NVMe IRQ 与加载线程是否跨 NUMA node。
- 文件系统压缩、校验和、dm-crypt 是否加入额外 CPU 路径。

更高 queue depth 可能提高吞吐，却也会增加其他延迟敏感 I/O 的排队时间。

## KV Cache Spill

把 KV cache 下沉到主存或 NVMe 能扩大上下文容量，但这是容量换延迟：

```text
GPU/NPU local memory
  ↕ PCIe DMA
host DRAM
  ↕ block I/O
NVMe
```

每下沉一层，都增加带宽差距、调度队列和不可预测尾延迟。Linux 提供 I/O 和内存机制，但选择何时 spill、预取哪些 block 通常属于用户态推理引擎策略。

## 可验证的启动实验

1. 冷 cache 记录完整加载和首请求时间。
2. 热 cache 重复运行，比较 major fault 与 NVMe bytes。
3. 分别测试 `read`、`mmap + prefault`、`mmap on demand`。
4. 记录 `filemap_fault`、block request issue/complete、NVMe IRQ。
5. 在 memcg 压力下重复，观察模型页是否被回收。

不要在生产机通过全局 drop_caches 制造冷启动；它会影响系统内其他工作负载。

## 源码入口

```text
fs/open.c, fs/read_write.c
mm/mmap.c, mm/memory.c, mm/filemap.c
block/blk-core.c, block/blk-mq.c
drivers/nvme/host/pci.c
io_uring/io_uring.c, io_uring/rw.c
```

---

> 下一篇：[调度、cgroup、NUMA 与资源治理 →](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/06-scheduling-resource-control)
