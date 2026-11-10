---
source: { type: "源码解读", project: "Linux", url: "https://github.com/torvalds/linux" }
title: "推理可观测性：把 P99 分解到内核等待点"
date: "2026-11-10T12:09:00+08:00"
category: [OS, Linux, CodeWiki, "7.4", "AI Infra"]
alsoCategories: [[AI, Infra, Inference, Linux, CodeWiki, "7.4"]]
contentType: "CodeWiki"
tags: ["Linux", "eBPF", "perf", "ftrace", "DAMON", "P99"]
description: "用 perf、tracepoint、eBPF、PSI、DAMON 和设备遥测构建推理延迟因果链，而非只观察 GPU utilization。"
readingTime: "20 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> [← 专题总览](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/00-overview) · 源码基线：Linux `v7.4-rc2`

## 目标：建立因果链

“GPU utilization 下降”不是根因。它可能表示模型小、CPU 没及时 feed、网络数据没到、发生 page fault、设备 reset，或采样窗口刚好错过短 kernel。观测应围绕请求时间线展开：

```text
request recv
 → runnable
 → CPU running
 → model/page ready
 → buffer mapped
 → job queued
 → job running
 → fence signaled
 → response sent
```

每段都要有开始、结束和关联 ID。内核 trace 只有 PID、CPU、inode、device/job id 等局部标识，通常需要用户态 span 携带 request/batch id 才能拼接。

## 工具分工

| 工具 | 最擅长回答 | 主要限制 |
|---|---|---|
| perf/PMU | CPU cycles、cache miss、branch、带宽 | 难直接关联单请求 |
| ftrace/tracepoint | 已定义内核事件的准确时间线 | 事件覆盖取决于子系统 |
| kprobe/fprobe/eBPF | 动态插桩和跨事件聚合 | 函数不属于稳定 ABI |
| PSI | CPU/memory/I/O stall 总体压力 | 不指出具体函数 |
| DAMON | 内存访问热度和工作集 | 采样而非逐访问 |
| debugfs/sysfs/devlink | 设备 queue、频率、健康状态 | 驱动接口不统一 |

## 分层指标

### CPU 与调度

- request thread runnable-to-running 延迟。
- involuntary context switch、migration、CPU quota throttling。
- IRQ/softirq 占用和 completion thread 唤醒。
- PSI CPU `some/full`。

### 内存

- major/minor fault、`filemap_fault` 延迟。
- direct reclaim、compaction、THP split/collapse。
- NUMA hint fault、page migration、remote access。
- memcg `memory.events`、PSI memory。

### 存储

- block request issue/complete 时间。
- queue depth、I/O size、merge、blk-cgroup delay。
- NVMe completion 与 IRQ affinity。

### 网络

- NAPI poll budget、softirq delay。
- TCP retransmit、socket queue。
- RDMA post-to-CQE 延迟和 outstanding WR。

### 加速器

- ioctl submit 时间不等于 job latency。
- entity queue wait、dependency fence wait。
- hardware start/end、reset、timeout。
- 频率、温度、功耗和内存迁移。

## 推荐的时间分解

```text
TTFT = 网络接收
     + 请求排队/batching
     + CPU 调度
     + 模型/页准备
     + buffer/IOMMU 准备
     + accelerator queue wait
     + prefill execution
     + 返回首 token

TPOT = decode queue wait
     + device execution
     + CPU sampling/postprocess
     + response flush
```

内核主要解释其中的 CPU 调度、页/I/O、网络、buffer 映射和设备队列接口部分；用户态 batching 和算子图仍需 runtime trace。

## 一次 P99 排障流程

1. 从服务 trace 选出慢请求，不先看全局平均值。
2. 判断慢在 submit 前、submit 到 fence、还是 fence 到 response。
3. submit 前慢：检查 run queue、fault、reclaim、network。
4. fence 慢：检查 dependency、DRM scheduler、firmware/hardware queue、降频。
5. fence 后慢：检查 completion wake-up、CPU contention、socket send。
6. 对比同一时间邻居 cgroup 和系统 PSI，确认是否资源争用。
7. 用多次样本验证，不因单次函数栈就下结论。

## eBPF 设计注意事项

- 优先使用 tracepoint/BTF 类型，少依赖易变内部函数签名。
- 对 PID、cgroup、device、queue 建维度，但控制 cardinality。
- ring buffer 满时要记录丢事件数，否则时间线会产生假空洞。
- 不在高频 packet/page 事件上无界采集完整栈。
- 生产采样需要评估 probe 自身开销。

## DAMON 的用途

DAMON 适合回答“哪些权重/KV 区域真正热”“工作集是否随序列长度增长”“回收是否命中热页”。它可以辅助制定预取、分层和回收策略，但采样粒度不适合替代设备 profiler。

## 源码入口

```text
kernel/events/                 perf events
kernel/trace/                  ftrace/tracepoint/ring buffer
kernel/bpf/                    BPF core
kernel/sched/psi.c             pressure stall information
mm/damon/                      Data Access MONitor
drivers/gpu/drm/*/*trace*      GPU/DRM tracepoint
drivers/accel/*/*trace*        NPU driver tracepoint（按驱动而异）
```

## 最小观测闭环

至少同时保留四类时间：用户 request/batch、CPU scheduling、device job/fence、系统 pressure/频率。只保留任何一类，都很容易把相关性误当因果性。

---

> 下一篇：[功耗、温度与 RAS →](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/10-power-thermal-ras)
