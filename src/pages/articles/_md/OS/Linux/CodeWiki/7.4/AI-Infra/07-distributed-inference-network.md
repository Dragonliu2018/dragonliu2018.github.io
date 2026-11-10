---
source: { type: "源码解读", project: "Linux", url: "https://github.com/torvalds/linux" }
title: "分布式推理网络：NAPI、XDP、TCP 与 RDMA"
date: "2026-11-10T12:07:00+08:00"
category: [OS, Linux, CodeWiki, "7.4", "AI Infra"]
alsoCategories: [[AI, Infra, Inference, Linux, CodeWiki, "7.4"]]
contentType: "CodeWiki"
tags: ["Linux", "RDMA", "XDP", "NAPI", "分布式推理"]
description: "从在线请求的 NAPI/TCP 路径到 RDMA queue pair、memory registration 和 GPUDirect 类数据通路，定位分布式推理瓶颈。"
readingTime: "21 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> [← 专题总览](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/00-overview) · 源码基线：Linux `v7.4-rc2`

## 两类网络流量

AI 推理网络至少分两类，不能用同一套指标判断：

| 流量 | 特征 | 关键目标 |
|---|---|---|
| north-south 请求流量 | 消息较小、连接多、对 P99 敏感 | 快速收包、唤醒和响应 |
| east-west 模型流量 | tensor/KV 大块传输、带宽高 | 低拷贝、低 CPU、稳定吞吐 |

前者通常走 TCP/HTTP/RPC；后者可能走 TCP、RoCE/InfiniBand RDMA 或厂商集体通信库。

## 普通收包路径

```text
NIC DMA 写 RX ring
  → MSI-X interrupt
  → napi_schedule
  → NET_RX_SOFTIRQ / net_rx_action
  → driver napi_poll
  → GRO
  → netif_receive_skb
  → IPv4/IPv6
  → TCP
  → socket receive queue
  → wake_up 推理服务线程
```

NAPI 在中断与轮询间折中；GRO 合并 packet 减少协议栈开销。高负载下，softirq budget、IRQ affinity、RSS queue 与应用线程的 NUMA 关系都会影响尾延迟。

## XDP 与 eBPF

XDP 在驱动接收路径早期执行 BPF program，可以 drop、redirect 或选择 socket/CPU。它适合 DDoS 过滤、L4 分流和减少无效请求进入完整协议栈，但不会理解 HTTP/token 语义。

AF_XDP 可让用户态直接消费特定 queue 的 frame；代价是应用要承担 buffer/ring 管理，并谨慎处理忙轮询和 CPU 独占。对于普通推理 API，成熟 TCP 栈往往更容易获得稳定性。

## RDMA 对象模型

```text
Protection Domain
  ├── Memory Region (MR): 注册可被 HCA 访问的内存
  ├── Queue Pair (QP): send queue + receive queue
  └── Completion Queue (CQ): 完成事件

post_send / post_recv
  → doorbell
  → HCA DMA
  → CQE
  → poll_cq / completion event
```

RDMA 的“零拷贝”依赖预注册内存。注册 MR 需要 pin page、建立 HCA/IOMMU translation 并维护访问 key，因此高频注册/注销会很贵；常用做法是维护长生命周期 buffer pool。

## GPU/NPU Direct 类路径

理想数据通路是 NIC 直接 DMA 到设备可用 buffer，减少 host staging：

```text
remote NIC → fabric → local NIC
                       │ PCIe P2P / peer mapping
                       ▼
                    GPU/NPU memory
```

它需要设备内存可被 peer 映射、IOMMU/PCIe 拓扑允许、双方驱动建立正确的 DMA 映射和同步。Linux RDMA/PCI/DMA-BUF 提供部分基础设施，但具体可用性高度依赖硬件与厂商驱动，不能从“支持 RDMA”直接推导“支持 device-memory direct”。

## NUMA 与 IRQ

NIC、CPU、host buffer 和 accelerator 最好位于同一 NUMA 邻域。典型反模式：

- NIC RX queue IRQ 在 node 0，服务线程在 node 1。
- MR 页分配在远端 node。
- completion thread 与 GPU submit thread 跨 socket 通信。
- RPS 把 packet 从硬件 RSS 选定的本地 CPU 再转发到远端 CPU。

优化前应先读取 PCIe/NUMA 拓扑和每个 queue 的 IRQ affinity，而不是只调整 socket buffer。

## 分布式推理中的拥塞与背压

prefill/decode 分离、tensor parallel 或 remote KV cache 会形成跨节点依赖。网络某个 stage 变慢时，不能无限向 QP/socket queue 填请求，否则只是把延迟藏进队列。

应同时观测：

- socket send/receive queue 或 QP outstanding WR。
- CQ completion latency。
- retransmit/ECN/PFC 等网络信号。
- GPU/NPU queue 是否因数据未到而出现气泡。
- batching 层是否把慢节点传播为 head-of-line blocking。

## 内核与用户态的边界

Linux 提供 TCP、RDMA verbs、routing、XDP、traffic control 和设备驱动。collective 算法、tensor 分片、KV placement、重试幂等和 request routing 通常属于用户态 runtime/orchestrator。分析问题时应把“网络 transport 慢”和“用户态通信拓扑不合理”分开。

## 源码入口

```text
net/core/dev.c                       NAPI/softirq 收发核心
net/ipv4/tcp_input.c, tcp_output.c   TCP
net/xdp/                             XDP 基础设施
drivers/net/                         NIC 驱动与 queue
drivers/infiniband/core/             RDMA core/uverbs
include/rdma/                        verbs 对象
drivers/vdpa/, drivers/vhost/        虚拟数据通路
```

---

> 下一篇：[虚拟化与多租户设备交付 →](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/08-virtualization-multitenancy)
