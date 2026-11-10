---
source: { type: "源码解读", project: "Linux", url: "https://github.com/torvalds/linux" }
title: "DRM/GPU 公共基础设施：GEM、Scheduler 与 Fence"
date: "2026-11-10T12:02:00+08:00"
category: [OS, Linux, CodeWiki, "7.4", "AI Infra"]
alsoCategories: [[AI, Infra, Inference, Linux, CodeWiki, "7.4"]]
contentType: "CodeWiki"
tags: ["Linux", "DRM", "GPU", "GEM", "DMA Fence"]
description: "面向计算而非显示解读 DRM：buffer object、GPUVM、job scheduler、DMA fence 和同步对象如何支撑推理。"
readingTime: "19 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> [← 专题总览](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/00-overview) · 源码基线：Linux `v7.4-rc2`

## 为什么 NPU 复用 DRM

GPU 和 NPU 虽然执行的指令不同，但主机侧需求高度相似：字符设备、per-process context、buffer object、设备虚拟地址、异步命令队列、依赖同步、超时与 reset。`drivers/accel` 因此直接使用 DRM core；`DRIVER_COMPUTE_ACCEL` 只是在设备呈现上与显示/render node 区分。

不要把 DRM 等同于显示。推理最关心的是以下四层：

```text
UAPI/ioctl
  ↓
GEM/TTM buffer ── GPUVM/VM_BIND
  ↓                    ↓
dma_resv + dma_fence   设备虚拟地址
  ↓
DRM scheduler entity/job
  ↓
driver run_job → hardware queue
```

## GEM、TTM 与 GPUVM

`drm_gem_object` 是驱动对 buffer 的共同外壳，负责大小、引用计数、mmap 和 dma-resv；底层存储可以来自系统内存、本地显存、shmem 或用户页。TTM 进一步处理 placement、eviction 和内存域迁移。GPUVM/VM_BIND 则把 BO 的某个区间映射到设备虚拟地址。

关键区别：

- BO 是存储对象；GPUVA 是设备地址空间中的映射。
- 一个 BO 可以被多个 context 映射到不同 GPUVA。
- `mmap` 只建立 CPU 视图，不自动保证设备映射存在。
- “显存不足”可能表现为 BO eviction/migration，而非普通进程 OOM。

## DRM Scheduler

调度层把驱动特定 job 包装成统一生命周期：

```text
drm_sched_job_init(job, entity, ...)
  → 收集显式/隐式依赖
drm_sched_job_arm(job)
  → 建立 scheduled/finished fence
drm_sched_entity_push_job(job)
  → entity FIFO
scheduler thread
  → 依赖已满足？
  → backend_ops->run_job(job)
  → 返回 hardware fence
hardware completion
  → signal hardware fence
  → signal drm_sched_fence.finished
```

`drm_sched_entity` 通常对应一个 context/queue；多个 entity 被映射到 scheduler run queue。驱动决定优先级、engine 数量和是否支持抢占。scheduler 的公平不代表硬件执行公平：固件和设备内部仍可能有独立队列策略。

## DMA Fence 与 Reservation Object

`dma_fence` 表示一个未来会完成的异步事件。它不是数据锁，而是时间依赖：“这个写操作完成后，另一个读操作才能开始”。

`dma_resv` 挂在共享 buffer 上，保存与该 buffer 相关的 fence。于是不同驱动可以形成跨设备依赖：

```text
摄像头写 DMA-BUF
  └── write fence A
NPU 读同一 DMA-BUF
  └── 等 A → inference → write fence B
显示/GPU 读输出
  └── 等 B
```

这类同步避免 CPU 主动轮询，但也会形成隐式依赖链。任何一个 fence 未 signal，后续流水线都可能看似“设备空闲但请求挂起”。

## Syncobj 与用户态同步

DRM syncobj 把一个或一条时间线 fence 暴露给用户态。推理 runtime 可用它表达：

- command buffer 等待数据上传完成。
- layer/pipeline stage 之间的依赖。
- 多 engine copy/compute 重叠。
- 跨进程共享 buffer 的完成状态。

同步设计应避免把所有 job 串在同一条 fence 链上，否则硬件并发会被软件依赖消掉。

## 推理性能中的三个队列

| 队列 | 所在层 | 典型等待原因 |
|---|---|---|
| runtime queue | 用户态 | batching、依赖图、请求优先级 |
| DRM scheduler queue | 内核 | entity 公平性、依赖 fence、credit |
| firmware/hardware queue | 设备 | engine 忙、抢占粒度、功耗状态 |

仅测量 ioctl 到返回，通常看不到后两层。正确做法是记录用户态 submit 时间、scheduler tracepoint、hardware fence signal 和最终响应时间。

## 重点源码

```text
drivers/gpu/drm/drm_drv.c              DRM device 生命周期
drivers/gpu/drm/drm_ioctl.c            ioctl 分发
drivers/gpu/drm/drm_gem.c              GEM core
drivers/gpu/drm/ttm/                   placement 与迁移
drivers/gpu/drm/drm_gpuvm.c            GPU virtual memory
drivers/gpu/drm/scheduler/sched_*.c    entity/job/fence scheduler
drivers/dma-buf/dma-fence.c            fence core
drivers/dma-buf/dma-resv.c             buffer reservation
```

可选一个真实实现交叉阅读：`drivers/gpu/drm/amd/amdgpu/amdgpu_job.c`、`drivers/gpu/drm/xe/xe_sched_job.c` 或 `drivers/accel/amdxdna/aie2_ctx.c`。

## 常见误区

- render node 并不等于“显示”；它通常是非特权 GPU 计算/渲染入口。
- fence signal 只表示对应工作完成，不自动说明结果语义正确。
- DMA-BUF 解决共享，不自动解决 cache coherency 和格式兼容。
- DRM scheduler 管理 job，不替代 cgroup 对 CPU、内存和 I/O 的治理。

---

> 下一篇：[设备内存、HMM 与统一地址空间 →](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/03-device-memory-hmm)
