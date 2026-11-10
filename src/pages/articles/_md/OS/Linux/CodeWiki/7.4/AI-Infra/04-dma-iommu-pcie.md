---
source: { type: "源码解读", project: "Linux", url: "https://github.com/torvalds/linux" }
title: "DMA、IOMMU 与 PCIe：Tensor 的设备数据通路"
date: "2026-11-10T12:04:00+08:00"
category: [OS, Linux, CodeWiki, "7.4", "AI Infra"]
alsoCategories: [[AI, Infra, Inference, Linux, CodeWiki, "7.4"]]
contentType: "CodeWiki"
tags: ["Linux", "DMA", "IOMMU", "PCIe", "PASID"]
description: "从用户页、scatter-gather 和 DMA mapping 到 IOVA、SVA、PASID、ATS 与 PCIe P2P，解释 tensor 如何安全到达设备。"
readingTime: "21 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> [← 专题总览](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/00-overview) · 源码基线：Linux `v7.4-rc2`

## 数据通路

加速器执行推理前，必须能访问 command、input、weight 和 output buffer。最常见的主机内存路径是：

```text
用户虚拟地址
  → pin_user_pages / GEM backing store
  → struct page[]
  → scatterlist / sg_table
  → dma_map_sg
  → IOMMU 映射
  → IOVA
  → 写入设备 descriptor
  → PCIe/SoC DMA engine
```

这里存在三套地址：用户虚拟地址、CPU physical address、设备看到的 DMA address/IOVA。只有在没有 IOMMU 且平台映射简单时，DMA address 才可能恰好等于物理地址；驱动不能依赖这个巧合。

## DMA API 的职责

DMA API 屏蔽 cache coherency、bounce buffer、IOMMU 和平台限制。常见接口分两类：

- coherent allocation：CPU 和设备长期共享，适合 ring、descriptor、mailbox，但不是无限廉价。
- streaming mapping：在一次传输前 map、完成后 unmap/sync，适合 bulk tensor 数据。

`dma_map_sg` 可能合并相邻条目，所以返回的 DMA segment 数不一定等于输入 `sg_table` 条目数。驱动应遍历 DMA 映射后的视图，而不是原始页列表。

## IOMMU：翻译和隔离

IOMMU 类似设备侧 MMU：它把 IOVA 翻译到主机物理页，并校验读写权限。

```text
Device request: PASID + IOVA + access
        │
        ▼
IOMMU domain / process address space
        │  page table walk
        ▼
Host physical page
```

对推理基础设施有三项直接价值：

1. 不连续物理页可呈现为连续 IOVA，简化设备访问。
2. 不同 VM、进程或 context 只能访问授权页，防止 DMA 越界读取模型和请求。
3. 支持 SVA/PASID 后，设备可按进程身份使用与 CPU 一致的虚拟地址语义。

## SVA、PASID 与 ATS

| 技术 | 解决的问题 | 不能替代什么 |
|---|---|---|
| PASID | 在一次设备请求中标识进程/地址空间 | 不负责建立页表 |
| SVA | CPU 与设备共享虚拟地址语义 | 不保证页已经驻留 |
| ATS | 设备缓存地址翻译，降低 IOMMU walk | 不能忽略失效协议 |
| PRI/page request | 设备缺页时请求主机处理 | 不保证 fault 延迟可接受 |

这些机制提升可编程性和多用户能力，但引入设备 TLB、失效队列和 page fault。低延迟推理通常仍要预先建立热点映射，避免把首次设备 fault 留在请求关键路径。

## DMA-BUF：跨设备共享

DMA-BUF 把一个 buffer 从 exporter 传给 importer：

```text
exporter
  → dma_buf_export
  → fd 传给另一个进程/驱动
importer
  → dma_buf_get
  → dma_buf_attach
  → dma_buf_map_attachment
  → sg_table
```

共享只解决“双方引用同一存储”，同步由 `dma_resv`/`dma_fence` 处理，CPU cache 访问则需要 begin/end CPU access 协议。摄像头 → NPU → GPU/display 的端侧 pipeline 是典型使用场景。

## PCIe 路径

PCIe 加速器通常涉及：

- BAR：寄存器、doorbell、mailbox 或设备内存 aperture。
- MSI-X：提交完成、错误和管理事件中断。
- SR-IOV：把一个 PF 切成多个 VF。
- ACS/IOMMU group：决定设备能否安全分配给不同租户。
- P2P DMA：GPU/NPU/NVMe/NIC 之间直接传输，避免数据绕经 CPU DRAM。

P2P 是否可用取决于 PCIe 拓扑、root complex、ACS、IOMMU 和驱动支持。看到“同一台机器”并不足以推断设备间可以直连。

## 性能成本模型

| 操作 | 成本来源 | 优化方向 |
|---|---|---|
| pin 用户页 | page walk、锁、引用计数 | 注册 buffer、池化复用 |
| IOMMU map | 页表分配、TLB invalidation | 批量映射、长生命周期 IOVA |
| H2D/D2H | PCIe 带宽和 NUMA 距离 | batch、双缓冲、就近分配 |
| interrupt | IRQ、softirq、线程唤醒 | coalescing、polling、affinity |
| bounce buffer | 拷贝与额外内存 | 正确 DMA mask/IOMMU 配置 |

“零拷贝”并不等于零成本：pin、map、同步、cache maintenance 和 fence wait 仍然存在。

## 源码入口

```text
kernel/dma/mapping.c                 DMA API
drivers/dma-buf/dma-buf.c           buffer export/import
drivers/dma-buf/dma-resv.c          隐式同步
drivers/dma-buf/dma-fence.c         完成事件
drivers/iommu/                       domain/SVA/PASID
drivers/pci/                         BAR、MSI-X、SR-IOV、P2P
include/linux/dma-mapping.h
include/linux/iommu.h
```

## 排障检查表

- IOMMU fault 中的 PASID/IOVA 是否属于目标 context？
- buffer 是否仍被 pin，还是进程退出后留下过期映射？
- 中断 affinity 是否落在远端 NUMA node？
- P2P 是否实际启用，还是退化为 host bounce？
- fence 等待是数据依赖，还是 completion IRQ 丢失？
- `dma_map_sg` 返回值和驱动实际提交的 segment 数是否一致？

---

> 下一篇：[模型加载、Page Cache 与 NVMe →](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/05-model-loading-io)
