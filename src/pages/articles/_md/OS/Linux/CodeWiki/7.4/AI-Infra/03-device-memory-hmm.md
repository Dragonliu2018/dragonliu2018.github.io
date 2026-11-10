---
source: { type: "源码解读", project: "Linux", url: "https://github.com/torvalds/linux" }
title: "设备内存、HMM 与统一地址空间"
date: "2026-11-10T12:03:00+08:00"
category: [OS, Linux, CodeWiki, "7.4", "AI Infra"]
alsoCategories: [[AI, Infra, Inference, Linux, CodeWiki, "7.4"]]
contentType: "CodeWiki"
tags: ["Linux", "HMM", "显存", "NUMA", "Unified Memory"]
description: "从 VMA、MMU notifier、HMM mirror 到 ZONE_DEVICE 和 device migration，解释 CPU 与加速器如何共享地址空间。"
readingTime: "20 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> [← 专题总览](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/00-overview) · 源码基线：Linux `v7.4-rc2`

## 问题：同一个指针，两套页表

用户态把一个指针交给 GPU/NPU，并不意味着设备能直接访问它。CPU 使用进程页表把虚拟地址翻译为物理页；设备可能有自己的 MMU、页表和本地显存。随后 CPU 又可能 `munmap`、COW、回收或迁移该页，因此设备页表必须及时失效。

HMM（Heterogeneous Memory Management）不是一个“统一内存分配器”，而是一组让驱动镜像 CPU 地址空间、处理失效和迁移设备页的基础设施。

## 四个核心机制

| 机制 | 作用 | 关键源码 |
|---|---|---|
| MMU notifier | CPU 页表变化时通知设备驱动 | `mm/mmu_notifier.c` |
| HMM mirror/range | 查询一段 CPU VA 当前映射的 PFN 和权限 | `mm/hmm.c` |
| `ZONE_DEVICE` | 给设备/持久内存地址范围建立 `struct page` | `mm/memremap.c` |
| device migration | 在系统内存与设备私有内存间迁移页 | `mm/migrate_device.c` |

## 地址空间镜像

典型驱动流程：

```text
创建 process/device context
  → mmu_notifier_register
  → 设备页表关联 mm_struct

提交访问用户 VA 的 job
  → hmm_range_fault / page-table walk
  → 得到 PFN、读写权限和有效位
  → 填充设备页表

CPU 修改映射
  → mmu_notifier invalidate_range_start
  → 驱动阻止新访问并失效设备 PTE/TLB
  → CPU 修改/释放页表
  → invalidate_range_end
```

失效协议的关键不是“收到通知”这么简单，而是保证设备不再对旧物理页发起 DMA 后，CPU 才能把该页重新分配给其他用途。

## Device-private page

`DEVICE_PRIVATE` 页主要驻留在设备内存，CPU 不能像普通 DRAM 一样直接访问。Linux 仍用 `struct page` 表示它，使反向映射、迁移和地址空间管理能够复用通用 MM。

当 CPU 访问设备私有页时，通常触发 fault，再由驱动把页迁回系统内存；设备访问系统页时也可能触发设备 fault 并迁向显存。统一虚拟地址只统一“名字”，不保证数据已位于正确的物理内存。

## 对模型权重和 KV Cache 的意义

| 数据 | 常见访问特征 | 内存策略关注点 |
|---|---|---|
| 模型权重 | 大、只读、重复扫描 | 预加载、共享、设备驻留、NUMA locality |
| KV cache | 随序列增长、频繁读写 | 容量、碎片、迁移、device-memory accounting |
| activation | 生命周期短、峰值明显 | allocator reuse、显存水位、避免迁移 |
| input/output | CPU 与设备交替访问 | pinned/pageable、coherency、批量映射 |

推理服务出现 page thrashing 时，平均设备利用率可能仍很高，但 TPOT 会出现长尾：某些请求的 KV cache 或权重页恰好需要迁移。

## Huge page 与 NUMA

HugeTLB/THP 可以减少 CPU TLB miss 和页表遍历，也能减少大量小页的映射元数据；但设备支持的页大小、IOMMU 粒度和迁移粒度未必相同。透明大页还可能在 fault 时触发分配/compaction，制造延迟尖峰。

NUMA 则决定主机内存离设备的距离。GPU/NPU 位于某个 PCIe root complex 下时，remote NUMA node 上的 pinned buffer 会消耗跨 socket 互联带宽。实际部署应同时约束 CPU affinity 和 memory policy，不能只绑 CPU。

## 三种容易混淆的内存

- pinned host memory：仍是主机 DRAM，但页不会随意迁移/回收，便于 DMA。
- device-private memory：物理上位于设备，CPU 访问需 fault/迁移或特殊映射。
- CXL/DAX memory：CPU 可寻址的扩展/持久内存，延迟和一致性模型与显存不同。

## 诊断路径

1. 检查 major/minor fault、THP split/compact 和 NUMA fault。
2. 检查设备驱动的 VM fault、eviction、migration 和 BO placement 计数。
3. 用 DAMON/perf 观察访问热度和 remote memory。
4. 把 migration/fault 时间与单请求 TTFT/TPOT 对齐。
5. 区分主机 OOM、memcg OOM 和 device-memory exhaustion。

## 源码阅读顺序

```text
Documentation/mm/hmm.rst
include/linux/hmm.h → mm/hmm.c
include/linux/mmu_notifier.h → mm/mmu_notifier.c
include/linux/memremap.h → mm/memremap.c
include/linux/migrate.h → mm/migrate_device.c
具体驱动的 VM/GEM/userptr 实现
```

## 结论

对推理而言，HMM 的价值不是“少写一次 memcpy”，而是把地址有效性、页位置和迁移纳入一个可协调的内核协议。它降低了用户态显式管理的复杂度，却把性能问题从一次显式拷贝变成更难预测的 fault 和迁移；生产系统仍需要预取、驻留和容量控制。

---

> 下一篇：[DMA、IOMMU 与 PCIe 数据通路 →](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/04-dma-iommu-pcie)
