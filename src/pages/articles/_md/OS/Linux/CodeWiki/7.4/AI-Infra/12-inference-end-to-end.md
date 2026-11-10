---
source: { type: "源码解读", project: "Linux", url: "https://github.com/torvalds/linux" }
title: "一次推理请求的端到端 Linux 内核路径"
date: "2026-11-10T12:12:00+08:00"
category: [OS, Linux, CodeWiki, "7.4", "AI Infra"]
alsoCategories: [[AI, Infra, Inference, Linux, CodeWiki, "7.4"]]
contentType: "CodeWiki"
tags: ["Linux", "AI 推理", "端到端", "调用链", "性能分析"]
description: "把网卡收包、CPU 调度、模型缺页、DMA/IOMMU、NPU job、fence completion 和 TCP 返回串成一条可观测调用链。"
readingTime: "24 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> [← 专题总览](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/00-overview) · 源码基线：Linux `v7.4-rc2`

## 场景和假设

假设一个在线服务通过 TCP 接收请求，模型文件位于本地 NVMe，用户态 runtime 使用上游 DRM/accel 风格的 NPU 驱动。不同框架和设备的 UAPI 会变化，但内核对象关系基本稳定。

本文刻意保留用户态边界：tokenize、batching、算子编译、attention 和 sampling 不由 Linux 内核实现。

## 总时间线

```text
Client
  │ packet
  ▼
NIC ─DMA→ RX ring ─NAPI→ TCP socket
                            │ wake
                            ▼
                     inference thread
                            │
          ┌─────────────────┼──────────────────┐
          │                 │                  │
       model page       input buffer      accelerator job
     VFS/page cache      GEM/DMA-BUF       DRM scheduler
          │                 │                  │
       NVMe/blk-mq       IOMMU/IOVA        firmware queue
          └─────────────────┴──────────────────┘
                                              │ interrupt
                                              ▼
                                         DMA fence signal
                                              │ wake
                                              ▼
                                      sampling / response
                                              │ TCP
                                              ▼
                                            Client
```

## 1. 请求进入网卡

NIC 把 frame DMA 到 RX ring，MSI-X 中断只做少量工作并调度 NAPI。`NET_RX_SOFTIRQ` 执行 poll，驱动构造 `sk_buff`，随后进入 GRO、IP 和 TCP，数据挂入 socket receive queue 并唤醒等待线程。

```text
MSI-X
 → napi_schedule
 → net_rx_action
 → driver napi_poll
 → napi_gro_receive/netif_receive_skb
 → ip_rcv
 → tcp_v4_rcv
 → socket receive queue
 → wake_up
```

可能等待：softirq backlog、NAPI budget、跨 NUMA IRQ、TCP 重传、socket queue。

## 2. 服务线程获得 CPU

线程从睡眠变为 runnable，但仍要由 scheduler 选中。cgroup CPU quota、CPU 上其他任务、IRQ 和线程 migration 都会增加 runnable-to-running 延迟。

关键对象从 `sock`/wait queue 变成 `task_struct`、runqueue、scheduling entity。此时 GPU/NPU utilization 可能为零，但根因仍在 CPU。

可能等待：run queue、quota throttling、priority inversion、远端 cache/NUMA。

## 3. 模型页准备

若模型已加载并驻留设备，此阶段可能不在单请求路径；冷启动、lazy `mmap` 或权重按需加载时则会发生：

```text
CPU access mapped weight
 → page fault
 → handle_mm_fault
 → filemap_fault
 → page cache miss
 → filesystem read_folio
 → submit_bio
 → blk_mq_submit_bio
 → nvme_queue_rq
 → NVMe completion
 → unlock folio / retry fault
```

热 page cache 只省去块 I/O，不等于权重已在设备内存。后续仍可能 H2D copy 或 device page migration。

可能等待：major fault、readahead 不匹配、memcg reclaim、blk-cgroup、NVMe queue、IRQ。

## 4. Buffer 与设备地址

runtime 将 input 写入 GEM BO、DMA-BUF 或用户注册 buffer。驱动获得 backing pages，构建 SG table，并通过 DMA/IOMMU API建立设备映射。

```text
user VA / GEM handle
 → pages or device-local storage
 → sg_table
 → dma_map_sg / GPUVM bind
 → IOMMU PTE
 → IOVA/GPUVA
```

长生命周期 buffer 通常复用映射；若每个请求都 pin/map/unmap，小请求的控制面成本会非常明显。

可能等待：GUP、IOMMU map、TLB invalidation、BO migration/eviction、dependency fence。

## 5. 创建并提交 Job

用户态通过 driver ioctl 提交 command buffer 和依赖。驱动校验对象、建立 job，并将其推入 DRM scheduler entity。

```text
driver exec ioctl
 → lookup BO/context
 → collect dma_resv/syncobj dependencies
 → drm_sched_job_init
 → drm_sched_job_arm
 → drm_sched_entity_push_job
 → scheduler waits dependencies
 → backend run_job
 → write descriptor/doorbell/mailbox
```

ioctl 可能在 job 进入硬件前返回。request span 应保存 job/fence 标识，才能把异步完成关联回来。

可能等待：runtime batch queue、entity queue、fence dependency、scheduler credit、firmware queue。

## 6. 设备执行

设备从 command queue 读取 descriptor，通过 DMA 访问权重、input 和 output。其间可能出现设备页 fault、HBM miss、PCIe fetch 或 firmware 调度。

Linux 通常看不到每个算子，只能通过 driver tracepoint、PMU、firmware profiler 或 fence 时间知道 job 级行为。算子 kernel 时间属于设备 profiler 领域，不应从 CPU function trace 推断。

可能等待：engine contention、device-memory bandwidth、page migration、功耗/温度降频、设备内部同步。

## 7. Completion 与 Fence

硬件完成后产生 MSI-X 或 firmware message：

```text
device interrupt
 → driver IRQ handler/thread
 → consume completion queue
 → update job status
 → dma_fence_signal
 → DRM scheduler marks finished
 → wake poll/wait/syncobj user
```

中断合并能提高吞吐，但可能增加单请求完成通知延迟。IRQ 在远端或繁忙 CPU 上也会让“设备早已完成、用户态尚未知道”。

可能等待：interrupt moderation、IRQ thread、lost/stale completion、reset、fence callback。

## 8. CPU 后处理并发送响应

服务线程被唤醒，读取 output，执行 sampling/formatting，再写 socket。写入可能只进入 send buffer，真正发包由 TCP qdisc 和 NIC 完成。

```text
fence wake-up
 → scheduler picks task
 → CPU reads result / sampling
 → sendmsg
 → tcp_sendmsg
 → qdisc/dev_queue_xmit
 → NIC TX ring
```

可能等待：CPU run queue、cache coherency、socket buffer、qdisc、NIC TX completion。

## 延迟账本

| 区间 | 建议时间戳 | 对应工具 |
|---|---|---|
| NIC → socket ready | RX/NAPI/TCP | NIC stats、tracepoint、BPF |
| socket ready → thread running | wake/running | `sched_wakeup`、`sched_switch` |
| thread → submit | fault/I/O/map | mm/block/IOMMU trace |
| submit → hardware start | entity/dependency queue | DRM/driver trace |
| hardware start → completion | device execution | device profiler/PMU |
| completion → thread running | IRQ/fence/wakeup | IRQ、fence、sched trace |
| thread → response TX | CPU/TCP/qdisc | userspace span、net trace |

满足关系：

```text
request latency
  = userspace queue
  + kernel scheduling/network/I/O/mapping
  + accelerator queue
  + accelerator execution
  + completion/postprocess/response
```

各项可能重叠，因此不能简单把所有独立 profiler 的 duration 相加；要以同一时钟域和因果边界计算 critical path。

## 三个典型故障案例

### TTFT 只在冷启动高

先比较 major fault 和 block I/O。若 NVMe 已结束但 submit 仍慢，再看权重 H2D、IOMMU mapping 和 device context 初始化。

### P99 周期性尖峰

检查 CPU quota period、memory reclaim/compaction、batch flush 周期、thermal governor、firmware scheduling quantum。周期本身是定位的重要线索。

### GPU/NPU 利用率低且 CPU 也不高

检查线程是否在 fence、socket、page fault 或 I/O 上睡眠；检查 NUMA memory bandwidth 和单线程 feeder。低 CPU utilization 不排除单个关键线程已经饱和。

## 可执行阅读路线

按一条真实请求选定以下符号逐步打点：

```text
net/core/dev.c:net_rx_action
net/ipv4/tcp_input.c
kernel/sched/core.c:__schedule
mm/filemap.c:filemap_fault/filemap_read
block/blk-mq.c:blk_mq_submit_bio
drivers/nvme/host/pci.c:nvme_queue_rq
具体 accel/GPU driver 的 exec ioctl
drivers/gpu/drm/scheduler/:drm_sched_entity_push_job
drivers/dma-buf/dma-fence.c:dma_fence_signal
net/ipv4/tcp_output.c
```

## 最终结论

Linux 对推理最重要的贡献不是某一个“AI 子系统”，而是把硬件、地址空间、异步完成、存储、网络、调度和隔离组合成一条可靠数据通路。优化时应寻找请求 critical path 上的等待，而不是孤立追求某个子系统的最高吞吐。

---

> [← 返回 Linux AI 推理基础设施总览](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/00-overview)
