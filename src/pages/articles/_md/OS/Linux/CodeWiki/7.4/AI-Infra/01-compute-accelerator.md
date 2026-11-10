---
source: { type: "源码解读", project: "Linux", url: "https://github.com/torvalds/linux" }
title: "Compute Accelerator：从 /dev/accel 到 NPU Job"
date: "2026-11-10T12:01:00+08:00"
category: [OS, Linux, CodeWiki, "7.4", "AI Infra"]
alsoCategories: [[AI, Infra, Inference, Linux, CodeWiki, "7.4"]]
contentType: "CodeWiki"
tags: ["Linux", "NPU", "DRM", "amdxdna", "AI 推理"]
description: "Linux compute accelerator 框架、六类上游 NPU 驱动，以及 context、buffer、job、fence 的完整生命周期。"
readingTime: "20 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> [← 专题总览](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/00-overview) · 源码基线：Linux `v7.4-rc2`

## 模块定位

`drivers/accel/` 是上游 Linux 对“只做计算、不提供显示”的加速器入口。`CONFIG_DRM_ACCEL` 明确面向 ML/DL 设备，同时复用 DRM 的设备、内存和同步设施。它使用独立的 major 261，并暴露 `/dev/accel/accel*`，避免图形用户栈误把 NPU 当显示 GPU。

当前 Kconfig 接入六组驱动：

| 驱动 | 设备定位 | 值得追踪的源码 |
|---|---|---|
| `amdxdna` | AMD XDNA NPU，文档明确支持 CNN/LLM 推理 | `amdxdna_ctx.c`、`amdxdna_gem.c`、`aie2_ctx.c` |
| `ethosu` | Arm Ethos-U 端侧 NPU | `ethosu_job.c`、`ethosu_gem.c` |
| `habanalabs` | Goya/Gaudi 计算加速器 | `common/`, `gaudi/`, `gaudi2/` |
| `ivpu` | Intel NPU/VPU | `ivpu_job.c`、`ivpu_gem.c`、`ivpu_mmu.c` |
| `qaic` | Qualcomm Cloud AI 100/80 | `qaic_control.c`、`qaic_data.c` |
| `rocket` | Rockchip RKNN/RKNPU | `rocket_job.c`、`rocket_gem.c` |

## 共同对象模型

不同设备的 UAPI 不统一，但驱动内部都需要解决同一组问题：

```text
drm_device                 一个物理/虚拟加速器
  ├── drm_file             一个打开设备的进程视图
  ├── driver context       地址空间、优先级、硬件资源分区
  ├── GEM buffer object    command/input/output/weight buffer
  ├── drm_sched_entity     某个 context 的软件提交队列
  ├── drm_sched_job        一次待调度工作
  └── dma_fence            job 的异步完成条件
```

`DRIVER_COMPUTE_ACCEL` 标记设备类型，`DEFINE_DRM_ACCEL_FOPS` 或 `accel_open` 把字符设备 open 接到 DRM。驱动随后通过私有 ioctl 完成 BO、context、队列和命令提交。

## 代表性调用链：AMD XDNA

AMD XDNA 是理解该框架的好入口，因为它同时展示 GEM、DRM scheduler、IOMMU/PASID、mailbox 和固件调度。

```text
open("/dev/accel/accel0")
  → accel_open
  → drm_open
  → 创建 drm_file/driver private state

ioctl(CREATE_BO / CREATE_CTX)
  → 分配 GEM BO
  → 建立 NPU hardware context
  → 绑定 PASID、列资源和 drm_sched_entity

ioctl(EXEC_CMD)
  → 校验 command BO 与依赖
  → drm_sched_job_init
  → drm_sched_job_arm
  → drm_sched_entity_push_job
  → scheduler backend run_job
  → mailbox/host queue 通知 NPU firmware

NPU 完成
  → MSI-X interrupt / firmware message
  → dma_fence_signal
  → 唤醒等待者或触发下游 job
```

注意：ioctl 返回不一定意味着推理已完成。异步接口通常返回一个 fence/sync object，真正完成发生在中断或固件消息路径。把 ioctl latency 当作 accelerator latency 会漏掉软件队列和硬件队列等待。

## 空间与时间调度

推理设备常同时采用两种调度：

- 空间切分：把计算 tile、memory tile、engine 或 VF 分给不同 context。
- 时间复用：多个 context 的 job 在同一 engine 上轮转或按优先级执行。

例如 AMD XDNA 把列组成空间分区，并以 PASID 隔离对主机内存的访问；DRM scheduler 负责软件 job 顺序，固件还可能做第二层硬件调度。因此“队列等待”至少要区分 userspace queue、DRM entity、run queue、firmware queue 和 device execution。

## Buffer 类型

一个推理请求通常至少涉及：

| Buffer | 内容 | 内核关注点 |
|---|---|---|
| command buffer | 设备指令与 descriptor | 格式校验、只读性、生命周期 |
| input/output BO | token embedding、tensor、结果 | DMA 映射、cache coherency |
| weight BO | 模型权重 | 容量、共享、迁移、预取 |
| userptr BO | 用户虚拟地址背后的页 | pin、mmu notifier、进程退出 |
| firmware buffer | 固件、日志、coredump | 签名、权限、错误恢复 |

## 失败与恢复

必须阅读的不只是 fast path：

- job timeout：设备慢、固件卡死和 fence 丢失的表现相同，恢复策略不同。
- context teardown：进程退出时必须停止新提交、等待或取消在途 job，再解除映射。
- device reset：旧 fence 应以错误完成，不能无限等待。
- firmware crash：日志和 coredump 要在 reset 前保存。
- hot-unplug/SR-IOV 变化：UAPI 对象仍可能被用户进程引用。

## 与推理指标的对应

| 现象 | 优先检查 |
|---|---|
| TTFT 高但设备利用率低 | 首次 BO 建立、IOMMU 映射、firmware/context 初始化 |
| TPOT 周期性尖峰 | scheduler quantum、抢占、固件队列、thermal throttling |
| 多租户吞吐骤降 | entity 优先级、空间分区、内存带宽、PASID/context 数 |
| 请求永久挂起 | completion IRQ、fence signal、reset error propagation |

## 源码阅读顺序

1. `drivers/accel/Kconfig`：确认框架边界。
2. `drivers/accel/drm_accel.c` 与 `include/drm/drm_accel.h`：设备节点入口。
3. 某驱动的 `*_drv.c`：`drm_driver`、PCI probe、ioctl 表。
4. `*_gem.c`：buffer 生命周期。
5. `*_ctx.c`、`*_job.c`：context 和提交。
6. IRQ/mailbox 与 reset：完成及失败路径。

## 适用边界

上游 `drivers/accel` 不等于所有 AI 加速器生态。许多数据中心 GPU/NPU 的用户态编译器、runtime 或部分内核模块由厂商维护。分析具体部署时，应先确认实际加载的模块和 `/dev` 节点，再判断本文调用链能否直接套用。

---

> 下一篇：[DRM/GPU 公共基础设施 →](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/02-drm-gpu-infrastructure)
