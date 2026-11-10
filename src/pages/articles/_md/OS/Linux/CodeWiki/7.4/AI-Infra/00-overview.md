---
source:
  type: "源码解读"
  project: "Linux"
  url: "https://github.com/torvalds/linux"
title: "Linux AI 推理基础设施总览"
date: "2026-11-10T12:00:00+08:00"
category: [OS, Linux, CodeWiki, "7.4", "AI Infra"]
alsoCategories: [[AI, Infra, Inference, Linux, CodeWiki, "7.4"]]
contentType: "CodeWiki"
tags: ["Linux", "AI Infra", "推理", "GPU", "NPU", "内核"]
description: "从一次推理请求出发，建立 Linux 计算设备、异构内存、I/O、网络、资源治理与可观测性的完整源码地图。"
readingTime: "18 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> **源码基线**：Linux `v7.4-rc2`，commit `7475ea8b58616b33c04afb976cf0fbaad9dd63fb`。本专题与 [Linux 7.1 核心子系统](/vibe-reading/articles/OS/Linux/CodeWiki/7.1/00-overview) 并列：后者解释通用内核，本专题只追踪 AI 推理依赖的内核数据路径。

## 边界：内核不执行 Transformer

PyTorch、vLLM、TensorRT、ONNX Runtime、CUDA/ROCm 和设备编译器主要位于用户态。Linux 内核不理解 token、attention 或 KV cache 的语义，它只看到进程、虚拟地址、文件页、socket、DMA 映射和设备命令。因此“Linux AI infra”准确地说是六类能力：

1. 暴露 GPU/NPU/FPGA，并提交、调度和完成计算任务。
2. 管理权重、activation、KV cache 对应的主存或设备内存。
3. 在 CPU、加速器、存储和网卡间搬运数据。
4. 为多个推理实例分配 CPU、内存、I/O 和设备资源。
5. 观察等待发生在调度、缺页、I/O、网络还是设备队列。
6. 在多租户环境中提供 DMA、进程、虚拟机和数据隔离。

```text
用户态推理运行时
  │  open/mmap/read/socket/ioctl
  ▼
VFS + 网络 + io_uring ──────── 模型、请求、远程 KV
  │
  ├── mm/HMM/THP/NUMA ─────── 权重、KV cache、device-private page
  │
  ├── DMA-BUF/DMA/IOMMU ───── buffer 共享、搬运、地址转换与隔离
  │
  └── DRM/accel driver ────── context、job、queue、fence、interrupt
             │
             ▼
          GPU / NPU

横切面：scheduler · cgroup · resctrl · KVM/VFIO · perf/eBPF · thermal/RAS
```

## 推理生命周期与内核模块

| 阶段 | 主要目录 | 内核看到的对象 | 主要影响指标 |
|---|---|---|---|
| 接收请求 | `drivers/net/`、`net/` | NAPI、`sk_buff`、socket | 排队延迟、P99 |
| 读取模型 | `fs/`、`mm/filemap.c`、`block/`、`drivers/nvme/` | file、folio、bio、request | 冷启动、TTFT |
| 准备内存 | `mm/`、`drivers/dma-buf/` | VMA、folio、GEM BO、DMA-BUF | 首次缺页、内存容量 |
| 建立设备访问 | `kernel/dma/`、`drivers/iommu/`、`drivers/pci/` | SG table、IOVA、PASID | 映射成本、安全性 |
| 提交推理 | `drivers/accel/`、`drivers/gpu/drm/` | context、job、entity、fence | queue wait、TPOT |
| 完成与返回 | IRQ、fence、scheduler、TCP | completion、wake-up、task | TPOT、尾延迟 |
| 资源治理 | `kernel/cgroup/`、`fs/resctrl/` | cgroup、cpuset、CLOSID/RMID | 隔离、公平性 |
| 诊断运维 | perf、ftrace、BPF、DAMON、hwmon、RAS | event、tracepoint、counter | 定位抖动与降频 |

## 模块依赖关系

`drivers/accel` 不是一座孤岛。它以 DRM 提供的设备模型、GEM、scheduler 和 fence 为骨架；buffer 通过 DMA API 与 IOMMU 变成设备可访问的 IOVA；涉及统一地址空间时又依赖 MMU notifier、HMM 和 device migration。设备通常挂在 PCIe 或 SoC interconnect 上，并由 firmware 执行底层命令。

这也解释了为什么只读一个 NPU 驱动无法理解真实推理性能：设备执行可能只占总时延的一部分，冷启动可能卡在 `filemap_fault`，在线尾延迟可能卡在 CPU 调度、NUMA 远端内存或网卡 IRQ。

## 专题导航

| 篇章 | 核心问题 |
|---|---|
| [01 Compute Accelerator](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/01-compute-accelerator) | `/dev/accel` 如何变成一次 NPU job？ |
| [02 DRM/GPU 基础设施](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/02-drm-gpu-infrastructure) | GEM、scheduler、fence 为什么能被 GPU/NPU 共用？ |
| [03 设备内存与 HMM](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/03-device-memory-hmm) | CPU 页表与设备内存如何保持一致？ |
| [04 DMA/IOMMU/PCIe](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/04-dma-iommu-pcie) | 用户 buffer 如何安全地被设备 DMA？ |
| [05 模型加载与 I/O](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/05-model-loading-io) | 权重如何从 NVMe 进入 page cache 和进程地址空间？ |
| [06 调度与资源治理](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/06-scheduling-resource-control) | 两个推理 Pod 如何避免互相拖垮？ |
| [07 分布式推理网络](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/07-distributed-inference-network) | TCP、XDP、RDMA 分别位于哪里？ |
| [08 虚拟化与多租户](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/08-virtualization-multitenancy) | 直通、SR-IOV、mdev 和 virtio 如何取舍？ |
| [09 可观测性](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/09-observability) | 如何把 P99 分解到各内核等待点？ |
| [10 功耗、温度与 RAS](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/10-power-thermal-ras) | 吞吐为何随运行时间下降，设备错误如何恢复？ |
| [11 安全与 Confidential AI](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/11-security-confidential-ai) | 模型、请求和 DMA 如何隔离？ |
| [12 端到端调用链](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/12-inference-end-to-end) | 一次请求如何贯穿所有子系统？ |

## 阅读原则

- 先追对象生命周期，再追函数：`file → folio → BO → IOVA → job → fence`。
- 区分控制面和数据面：ioctl 建 context 是控制面，DMA 和 command queue 是数据面。
- 区分容量问题与带宽问题：CXL 扩容不等于 HBM；page cache 命中也不等于设备本地命中。
- 区分平均吞吐与尾延迟：批处理提高吞吐，却可能放大队列等待和 head-of-line blocking。
- 不把厂商用户态运行时的行为归因给通用内核；源码中没有证据时只描述接口边界。

## 核心源码入口

```text
drivers/accel/Kconfig                 计算加速器框架入口
drivers/accel/drm_accel.c             accel 字符设备接入 DRM
drivers/gpu/drm/scheduler/            通用 GPU/accelerator job scheduler
drivers/dma-buf/                      跨设备 buffer 与 fence
mm/hmm.c, mm/migrate_device.c         地址空间镜像与设备页迁移
drivers/iommu/                        IOVA、SVA、PASID 与隔离
kernel/cgroup/, fs/resctrl/           资源治理
kernel/trace/, kernel/events/         内核观测
```

---

> 下一篇：[Compute Accelerator：从 `/dev/accel` 到 NPU job →](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/01-compute-accelerator)
