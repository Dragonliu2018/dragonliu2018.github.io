---
source: { type: "源码解读", project: "Linux", url: "https://github.com/torvalds/linux" }
title: "推理调度与资源治理：Scheduler、cgroup、NUMA 与 resctrl"
date: "2026-11-10T12:06:00+08:00"
category: [OS, Linux, CodeWiki, "7.4", "AI Infra"]
alsoCategories: [[AI, Infra, Inference, Linux, CodeWiki, "7.4"]]
contentType: "CodeWiki"
tags: ["Linux", "cgroup", "NUMA", "resctrl", "推理调度"]
description: "从 EEVDF、CPU affinity 和 cpuset 到 memory/io/dmem cgroup 与 resctrl，分析多租户推理的资源隔离。"
readingTime: "21 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> [← 专题总览](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/00-overview) · 源码基线：Linux `v7.4-rc2`

## GPU 推理为什么仍关心 CPU Scheduler

一次 GPU/NPU 推理仍有大量 CPU 工作：RPC、tokenize、batching、采样、内存注册、command submission、completion 处理。设备完成后若服务线程迟迟得不到 CPU，外部看到的 TPOT 仍会上升。

Linux 普通调度类以 EEVDF 选择 eligible 且 virtual deadline 较早的任务；它优化通用公平性，不认识“这个线程正在阻塞整批 token”。推理系统需要通过优先级、affinity、线程模型和负载隔离表达需求，而不能期待内核自动理解请求 DAG。

## 三类调度对象

```text
CPU task scheduler       调度用户线程、IRQ thread、内核 worker
DRM/accelerator scheduler 调度设备 job/entity
userspace batch scheduler 调度请求、sequence、prefill/decode
```

三者独立又相互阻塞。例如用户态 batching 线程没运行，就没有设备 job；设备 fence 未完成，CPU task 会睡眠；IRQ 落在繁忙 CPU 上，又会延迟 fence signal。

## cgroup v2 控制面

| 控制器/接口 | 推理用途 | 常见副作用 |
|---|---|---|
| `cpu.max`、`cpu.weight` | CPU 配额和份额 | quota period 造成节拍式 throttling |
| `cpuset.cpus` | 固定服务 CPU | 配置不当导致热点或失去负载均衡 |
| `cpuset.mems` | 限定内存 NUMA node | 容量不足触发远端/回收失败 |
| `memory.high` | 软压力和回收 | 请求线程同步回收、P99 上升 |
| `memory.max` | 硬上限 | memcg OOM |
| `io.max`、`io.weight` | 模型加载/spill 限速 | 冷启动延长 |
| `hugetlb.*` | 大页配额 | 预留不足导致映射失败 |
| `rdma.max` | RDMA 资源配额 | QP/MR 创建失败 |
| `dmem.*` | 设备内存容量治理 | 依赖驱动接入和内核配置 |

配额能防止邻居失控，但限制点常进入请求同步路径。特别是 `memory.high` 回收和 CPU quota throttling，会制造规律性的尾延迟尖峰。

## NUMA 与设备拓扑

正确绑定需要同时考虑：

1. 加速器所在 PCIe NUMA node。
2. NIC/NVMe 的 NUMA node。
3. submit/completion 线程所在 CPU。
4. model host buffer 实际分配 node。
5. IRQ affinity。

只设置 `taskset` 不会自动迁移已经分配的内存，也不会改变设备 IRQ。推荐先按拓扑定义 cpuset，再启动进程完成内存分配；迁移存量页要单独验证代价和成功率。

## resctrl

resctrl 通过 CLOSID/RMID 控制和监控共享缓存、内存带宽等平台资源。它对以下场景有价值：

- CPU inference 共享 LLC。
- tokenizer/preprocessing 与其他租户争用内存带宽。
- GPU/NPU feed pipeline 被 host memory bandwidth 限制。
- 需要按租户统计 LLC occupancy/MBM。

resctrl 是硬件能力的抽象，不同架构和平台提供的资源不同；不能假设所有服务器都支持同一套控制项。

## sched_ext 的位置

`sched_ext` 允许 BPF scheduler 实现自定义 CPU 调度策略，可研究 deadline、request criticality 或 accelerator feeder 优先级。但它只调度 CPU task，不直接调度 GPU job，也不能绕过 cgroup、IRQ 和设备固件队列。

生产使用前必须验证 scheduler 退出、stall fallback、CPU hotplug 和极端过载时的行为。

## 两个推理 Pod 互相干扰的因果链

```text
Pod B 增大 batch
  → pinned host memory / KV cache 增长
  → memcg 或全局内存压力
  → Pod A 模型页回收 / NUMA fallback
  → A 出现 major fault 或 remote access
  → submit thread 等待
  → GPU queue 出现气泡
  → A 的 TTFT/P99 上升
```

另一个常见链条是共享 LLC/内存带宽饱和，CPU 利用率并不高，但 tokenizer 和 H2D feed 明显变慢。

## 推荐治理顺序

1. 先定义设备与 NUMA 拓扑边界。
2. 为关键 CPU 和 IRQ 预留可运行时间。
3. 设置 memory protection/limit，监控 reclaim 和 OOM。
4. 对模型加载和 spill 设置合理 I/O 权重，而非盲目硬限速。
5. 平台支持时用 resctrl 观察缓存/带宽，再决定分区。
6. 最后才考虑自定义 scheduler。

## 源码入口

```text
kernel/sched/core.c, kernel/sched/fair.c
kernel/sched/ext/ext.c
kernel/cgroup/
kernel/cgroup/cpuset.c
mm/memcontrol.c
block/blk-cgroup.c
fs/resctrl/
kernel/sched/psi.c
Documentation/admin-guide/cgroup-v2.rst
```

---

> 下一篇：[分布式推理网络：NAPI、XDP 与 RDMA →](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/07-distributed-inference-network)
