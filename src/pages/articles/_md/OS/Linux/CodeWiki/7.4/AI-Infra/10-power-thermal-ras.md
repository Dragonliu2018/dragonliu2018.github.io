---
source: { type: "源码解读", project: "Linux", url: "https://github.com/torvalds/linux" }
title: "推理设备的功耗、温度与 RAS"
date: "2026-11-10T12:10:00+08:00"
category: [OS, Linux, CodeWiki, "7.4", "AI Infra"]
alsoCategories: [[AI, Infra, Inference, Linux, CodeWiki, "7.4"]]
contentType: "CodeWiki"
tags: ["Linux", "Thermal", "Power", "RAS", "设备恢复"]
description: "解释 cpufreq/devfreq、thermal、powercap、hwmon、EDAC、PCIe AER 与设备 reset 如何影响持续推理吞吐。"
readingTime: "17 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> [← 专题总览](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/00-overview) · 源码基线：Linux `v7.4-rc2`

## 稳态性能不是峰值性能

推理 benchmark 刚开始时设备温度低、功耗余量大，频率可短时升高；运行数分钟后受 thermal 或 power limit 约束，吞吐回落。若只报告前几十秒，得到的是 burst 性能而非生产稳态。

```text
负载上升
 → 功耗/温度上升
 → governor/cooling device 降频
 → job execution 变长
 → queue 增长
 → P99 上升
```

## Linux 中的控制模块

| 子系统 | 作用 |
|---|---|
| `cpufreq` | CPU performance state |
| `devfreq` | GPU/NPU/内存等设备频率 governor |
| thermal | thermal zone、trip point、cooling device |
| powercap | RAPL 等功耗上限接口 |
| hwmon | 温度、电压、风扇、功率和传感器 |
| OPP | SoC 设备频率-电压工作点 |
| PM domain/runtime PM | 空闲时关电、首次请求唤醒 |

runtime PM 会影响第一批请求：设备从低功耗状态恢复、重载 firmware 或重新建上下文，都可能进入 TTFT。持续低 QPS 服务尤其要评估 autosuspend delay。

## RAS 层次

```text
DRAM/HBM ECC          → corrected/uncorrected error
PCIe AER              → correctable/non-fatal/fatal link/device error
IOMMU fault           → 非法 DMA/页表问题
firmware watchdog     → 设备固件卡死
job timeout           → 单 queue/context 无进展
device reset          → engine/function/full-device 恢复
```

错误处理的目标不是简单“把设备重启”，而是保证所有在途 job 有确定结果、buffer 不被提前复用、用户态能区分可重试与永久失败。

## Reset 与 Fence

正确恢复通常需要：

1. 停止新 job 进入硬件。
2. 标记或取消在途 job。
3. 以错误 signal 对应 fence，唤醒等待者。
4. 保存 coredump/firmware log。
5. reset engine、function 或整卡。
6. 重建页表、queue、firmware state。
7. 明确哪些 context/BO 仍有效。

若 reset 后旧 fence 永不 signal，用户态表现为请求永久挂死；若过早 signal 成功，则可能消费未完成的输出。

## 故障域

| 恢复粒度 | 影响范围 | 代价 |
|---|---|---|
| job abort | 单请求 | 最小，但硬件未必支持 |
| context reset | 单租户 | 需要 context 隔离 |
| engine reset | 一类 queue | 影响同 engine 用户 |
| function reset | PF/VF | 重建 PCI/firmware state |
| full-device reset | 整卡 | 所有租户中断 |

多租户设备的关键质量之一，就是能否把错误限制在最小故障域。

## 生产观测

- 同时记录 frequency、power、temperature、throttle reason。
- 把设备错误、AER、IOMMU fault 与 request failure 对齐。
- 记录 corrected error 的增长率，而不只告警 uncorrected error。
- reset 次数应按 device/context 分类，并保留 reset 前日志。
- 在容量规划中使用热稳态吞吐和最差环境温度。

## 源码入口

```text
drivers/thermal/
drivers/hwmon/
drivers/devfreq/
drivers/cpufreq/
drivers/powercap/
drivers/edac/, drivers/ras/
drivers/pci/pcie/aer.c
drivers/accel/* 的 pm/error/coredump/reset 路径
drivers/gpu/drm/* 的 devfreq/ras/reset 路径
```

---

> 下一篇：[安全与 Confidential AI →](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/11-security-confidential-ai)
