---
source: { type: "源码解读", project: "Linux", url: "https://github.com/torvalds/linux" }
title: "AI 推理安全与 Confidential AI 的内核边界"
date: "2026-11-10T12:11:00+08:00"
category: [OS, Linux, CodeWiki, "7.4", "AI Infra"]
alsoCategories: [[AI, Infra, Inference, Linux, CodeWiki, "7.4"]]
contentType: "CodeWiki"
tags: ["Linux", "Confidential AI", "IOMMU", "LSM", "fs-verity"]
description: "从模型完整性、进程隔离和 DMA 防护，到 TEE/机密虚拟机与设备可信链，建立 AI 推理威胁模型。"
readingTime: "19 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> [← 专题总览](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/00-overview) · 源码基线：Linux `v7.4-rc2`

## 先定义保护对象

AI 推理常同时保护：

- 模型权重和 adapter：知识产权与供应链完整性。
- 用户 prompt、embedding、KV cache 和输出：数据机密性。
- runtime、driver、firmware：执行完整性。
- 服务可用性：防止恶意租户耗尽 device memory、queue 或 reset 整卡。

不同机制覆盖不同边界，不存在一个 `confidential=true` 就全部解决。

## 分层防护

| 层 | 机制 | 保护内容 |
|---|---|---|
| 文件 | dm-verity/fs-verity、IMA、签名 | 模型/runtime 未被篡改 |
| 进程 | UID、namespace、LSM、seccomp | 文件、进程、syscall 权限 |
| 容器资源 | cgroup | 防止 CPU/内存/I/O 资源耗尽 |
| 设备 DMA | IOMMU、PASID、VFIO domain | 设备只能访问授权页 |
| 设备命令 | driver UAPI validation、firmware | 防止越权寄存器/命令访问 |
| VM 内存 | SEV-SNP/TDX 等机密计算 | host 对 guest 内存的访问受限 |
| 传输 | TLS/IPsec/MACsec/RDMA 安全扩展 | 网络中的数据 |

## 模型完整性

fs-verity 为只读文件建立 Merkle tree，并在读取时验证数据；IMA 可度量或评估文件。它们适合检测模型文件和 runtime 被静态篡改，但不保证：

- 用户态加载后内存中的数据永不被修改。
- 模型本身没有后门。
- 文件名/元数据等所有语义都被保护。
- 解密密钥不会被进程或 host 窃取。

若模型以 shard、压缩包或远程对象形式加载，需要明确校验发生在哪一层。

## IOMMU 与设备隔离

没有 IOMMU 时，一个失控设备可能 DMA 到任意主机内存。IOMMU domain 将设备限制在映射页；PASID/SVA 进一步区分同一设备上的进程地址空间。

但 IOMMU 不检查设备命令语义。例如某个合法映射中的 buffer 是否属于另一个 context、firmware 命令是否能读取设备本地内存，仍需 driver/firmware 隔离。

## LSM、namespace 与 seccomp

- namespace 隔离视图和标识符，不本身决定所有访问权限。
- cgroup 管资源，不是安全访问控制。
- LSM 对文件、进程、socket、BPF 等对象实施策略。
- seccomp 限制可调用 syscall，但不能验证 ioctl 内部命令语义。

设备 UAPI 往往大量使用 ioctl，因此仅允许 `ioctl` syscall 仍可能暴露宽广攻击面；应结合设备节点权限、LSM 和驱动自身校验。

## 机密虚拟机与设备

机密 VM 可以保护 guest DRAM，使 host 难以直接读取；设备 DMA 却需要共享或受保护映射。由此产生关键边界：

```text
encrypted private guest memory
  ↕ 显式 share / bounce / secure-IOMMU protocol
device-accessible memory
```

如果加速器本身不支持受保护执行和可信 attestation，数据进入设备后可能离开 CPU 机密计算边界。完整 Confidential AI 还需要设备 firmware、device memory、DMA link、attestation 和密钥注入共同参与。

## 多租户残留与侧信道

设备 context 销毁时需考虑：

- 本地显存/HBM 是否清零。
- command queue 和 firmware log 是否含敏感数据。
- reset 后旧映射和 PASID 是否失效。
- 共享 cache、带宽和执行时间是否泄漏行为特征。
- debugfs/perf counter 是否向非特权租户暴露其他 context。

强隔离通常会牺牲共享、调试能力或性能，需要显式记录威胁模型与取舍。

## 最小威胁模型检查表

1. 攻击者是同容器、同主机租户、host admin，还是物理攻击者？
2. 需要机密性、完整性、可用性中的哪些？
3. 数据在哪些时刻以明文存在？
4. CPU、内核、VMM、driver、firmware、设备分别是否可信？
5. reset、coredump、swap、hibernation 和日志是否泄漏数据？
6. attestation 最终证明了哪些组件和版本？

## 源码入口

```text
security/                    LSM、integrity、keys、lockdown
fs/verity/                   fs-verity
security/integrity/ima/      IMA
drivers/iommu/               DMA 隔离
drivers/vfio/                安全设备分配
drivers/tee/                 TEE 框架
arch/x86/coco/               x86 confidential computing 公共代码
arch/x86/virt/svm/           AMD SEV host 相关支持
arch/x86/virt/vmx/tdx/       Intel TDX host 相关支持
crypto/                      内核密码学 API
```

---

> 下一篇：[一次推理请求的端到端内核路径 →](/vibe-reading/articles/OS/Linux/CodeWiki/7.4/AI-Infra/12-inference-end-to-end)
