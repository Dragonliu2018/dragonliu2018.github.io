---
source: { type: "源码解读", project: "Linux", url: "https://github.com/torvalds/linux" }
title: "AI 设备虚拟化与多租户：KVM、VFIO、SR-IOV 与 vhost"
date: "2026-11-10T12:08:00+08:00"
category: [OS, Linux, CodeWiki, "7.4", "AI Infra"]
alsoCategories: [[AI, Infra, Inference, Linux, CodeWiki, "7.4"]]
contentType: "CodeWiki"
tags: ["Linux", "KVM", "VFIO", "SR-IOV", "多租户"]
description: "比较容器共享、VFIO 直通、SR-IOV、mdev 与 virtio/vhost 的设备交付路径、性能边界和隔离条件。"
readingTime: "19 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> [← 专题总览](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/00-overview) · 源码基线：Linux `v7.4-rc2`

## 四种设备交付模型

| 模型 | 数据路径 | 性能 | 隔离 | 灵活性 |
|---|---|---:|---:|---:|
| 宿主/容器共享设备 | guest 不存在，进程共用宿主驱动 | 高 | 取决于驱动 context/PASID | 高 |
| VFIO 整设备直通 | VM 直接访问真实 BAR/IRQ/DMA | 接近原生 | 强，但设备独占 | 低 |
| SR-IOV VF 直通 | PF 创建多个 VF，分别交给 VM | 高 | 硬件提供 | 中 |
| mediated/virtio 设备 | host backend 复用真实设备 | 中到高 | 软件+IOMMU | 高 |

容器不是硬件虚拟化：把 `/dev/accel0` 或 render node 映射进容器，仍使用同一个宿主驱动。namespace/cgroup 控制进程和部分资源，但设备内部公平性取决于驱动与固件。

## VFIO 数据与控制面

VFIO 的核心目标是把设备安全交给用户态 VMM：

```text
QEMU/VMM
  → VFIO device fd
  → 查询 region/IRQ
  → mmap BAR
  → 建 guest IOVA → host page 映射
  → IOMMU domain
  → 设备 DMA 只能访问 VM 授权页
```

VFIO 安全边界以 IOMMU group 为基础。如果多个设备无法在硬件上隔离，它们可能属于同一 group，不能随意拆给不同租户。ACS override 等绕过方式会改变安全假设，不能只按“功能可用”判断。

## KVM 的角色

KVM 虚拟化 CPU、内存和中断，VFIO 负责实际设备。设备 MSI-X 最终注入 vCPU；guest page 被 pin 并映射到 IOMMU。于是 VM 推理延迟还受到：

- vCPU scheduling/steal time。
- guest virtual NUMA 与 host NUMA 是否对齐。
- guest memory backing 和 huge page。
- interrupt remapping 与 vCPU wake-up。
- live migration 对 pinned/device state 的限制。

直通设备并不意味着完全绕开宿主内核；IOMMU、KVM、VFIO 和 host scheduler 仍在控制面与中断路径上。

## SR-IOV

SR-IOV 由 PF 驱动创建 VF。每个 VF拥有独立 PCI function、BAR、queue 和 requester identity，可被 VFIO 交给 VM。优势是数据面接近原生；限制是：

- 切分粒度由硬件决定。
- 设备本地内存、engine 和带宽是否真正隔离取决于硬件/固件。
- PF reset、firmware update 和错误恢复可能影响所有 VF。
- VF 数量和功能通常少于 PF。

## mdev 与软件复用

mediated device 让宿主驱动创建多个逻辑设备，再通过 VFIO UAPI 暴露给 VM。它可以实现比硬件 VF 更灵活的时间/空间切分，但 host driver 需要承担地址转换、命令校验、调度和 migration state。

并非所有当前 GPU/NPU 驱动都实现相同 mdev 能力，部署前必须以实际驱动 UAPI 为准。

## virtio、vhost 与 vDPA

virtio 定义前后端共享的 virtqueue；guest frontend 写 descriptor，host backend 消费。vhost 把 backend data path 放入内核，减少 QEMU 往返；vDPA 则让硬件执行 virtio data path。

它们在 AI infra 中最成熟的用途通常是网络和存储，而不是统一的 NPU 计算 UAPI：

```text
guest virtio-net/blk
  → virtqueue
  → vhost/vDPA backend
  → NIC/NVMe
```

设备计算仍常使用 VFIO/SR-IOV 或厂商虚拟设备方案。

## 多租户必须同时隔离的资源

1. 地址空间：IOMMU domain、PASID、设备 MMU。
2. 命令流：禁止租户提交越权 firmware command。
3. 设备内存：容量、残留数据、回收与清零。
4. engine time：调度、公平性、抢占和 timeout。
5. PCIe/内存带宽：否则存在 noisy neighbor。
6. 错误域：单 context reset 还是整卡 reset。

只完成第一项不等于实现完整多租户隔离。

## 选型建议

- 单租户、性能优先：整设备 VFIO 直通。
- 硬件原生切分成熟：SR-IOV。
- 容器化共享和快速弹性：宿主驱动 context，但需设备资源治理。
- 需要稳定虚拟 ABI 或 migration：评估 mediated/virtio 方案及驱动成熟度。

## 源码入口

```text
virt/kvm/
drivers/vfio/
drivers/pci/iov.c
drivers/virtio/
drivers/vhost/
drivers/vdpa/
drivers/iommu/
Documentation/driver-api/vfio*.rst
```

---

> 下一篇：[推理可观测性 →](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/09-observability)
