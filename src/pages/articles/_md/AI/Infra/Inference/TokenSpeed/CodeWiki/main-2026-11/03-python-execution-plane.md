---
source:
  type: "源码解读"
  project: "TokenSpeed"
  url: "https://github.com/lightseekorg/tokenspeed"
title: "Python 执行面"
date: "2026-11-09T23:53:34+08:00"
category: [AI, Infra, Inference, TokenSpeed, CodeWiki, "main-2026-11"]
contentType: "CodeWiki"
tags: ["TokenSpeed", "Python", "PyTorch", "CUDA Graph", "ModelExecutor", "Speculative Decoding"]
description: "解读 TokenSpeed 的 Python 数据面：DeviceSpecs/DeviceHandle 能力分离、固定 stream 顺序、统一 forward 与推测解码。"
readingTime: "20 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> [← 返回概览](/vibe-reading/articles/AI/Infra/Inference/TokenSpeed/CodeWiki/main-2026-11/00-overview)

---

## 模块定位

`python/tokenspeed/runtime/execution/` 是 scheduler plan 与真实 GPU work 之间的执行面。它既要保留 Python 生态的模型开发速度，又必须服从原生控制面的所有权约束：所有 CUDA 操作进入同一个 forward thread；每轮 cache copy、zero、PD transfer、模型 forward 的顺序固定；控制线程只能查询已经落地的 host result。

该模块的核心不是某个 `forward()`，而是把“事实”和“能力”拆开。`DeviceSpecs` 是控制面可永久保存的纯值；`DeviceHandle` 是运行时唯一 GPU 能力面；`DeviceBuild` 只在 startup 短暂同时持有两者以及 Host/PD 启动资源。

## 模块架构

![Python 执行面的构建产物与运行期组件](/vibe-reading/images/articles/tokenspeed-internals/03-execution-architecture.svg)

`build_device_side()` 构造 target/draft `ModelRunner`、Attention cache、sampling backend、drafter 和 `ModelExecutor`，完成 warmup/autotune/CUDA Graph capture，再返回冻结的 `DeviceBuild`。运行期 `HostDataPlane` 只保留 `DeviceHandle`；scheduler 配置从 `DeviceSpecs` 生成，避免控制面为了读取 cache geometry 而持有可执行对象。

`ModelExecutor` 是一次模型 step 的编排者：它维护 `RuntimeStates`、`InputBuffers`、Attention backend、sampling backend、可选 drafter 与 graph runner。`ModelRunner` 则封装具体模型加载和 `model.forward()`，让 executor 不感知每个 checkpoint 的类结构。

## 调用链路

![DeviceHandle 执行一轮 plan 的顺序](/vibe-reading/images/articles/tokenspeed-internals/03-execution-order.svg)

`HostDataPlane.execute()` 从 `ExecutionPlan.forward` 和已 admission 请求组装 `PlannedForward`，然后调用 `DeviceHandle.execute()`。后者严格按“会读取旧 page 的 store → page copy → zero → load/restore → PD remote stream → model forward”的顺序提交。forward 进入 `ModelExecutor.execute_forward_op()`，组装 `ForwardContext`，执行 target forward、sampling/verify、drafter，并把必要输出异步复制到 Host。

<details>
<summary>方法速查表</summary>

| 方法 | 一行职责 | 关键设计决策 |
| --- | --- | --- |
| `build_device_side()` | 一次性构造并冻结 GPU 数据面 | 启动期完成选择、warmup、capture |
| `DeviceHandle.execute()` | 消费一轮完整 plan | 操作顺序本身就是 page reuse 正确性证明 |
| `DeviceHandle._launch_forward()` | 异步启动模型 step | 不在 per-round path 等待 device |
| `ModelExecutor.execute_forward_op()` | bridge operation → input buffers → forward | prefill/decode/spec 共用入口 |
| `ModelExecutor._forward_step()` | target、sample/verify、draft 主链路 | speculation 是组合组件，不是第二 executor |
| `ModelRunner.forward()` | 调用具体 checkpoint model | 仅按显式签名传递可选参数 |
| `ForwardStepRunner` | eager / CUDA Graph 选择与 replay | 同一 metadata contract 支持两条执行形态 |

</details>

## 核心实现

### DeviceSpecs 与 DeviceHandle 的能力分离

`DeviceSpecs` 只包含 cache geometry、cache groups、spec width、是否支持 PD/prompt logprobs 等纯值：

```python title="python/tokenspeed/runtime/execution/device.py"
@dataclass(frozen=True)
class DeviceBuild:
    specs: DeviceSpecs
    transfer: Any
    handle: "DeviceHandle"
    host_cache: HostCacheResources | None
    encoder_model_facts: Any
```

这种拆分解决一个常见架构泄漏：如果 scheduler 配置通过 `handle.cache_pool.size` 读取，控制面就间接持有 cache pool，未来很容易“顺便”调用一个 GPU 方法。现在读取事实的调用者根本拿不到能力对象。

### plan 内顺序处理同轮 page 复用

同一 plan 可能先把 victim 的 page 写回 Host，又把该 page 分配给新请求并清零。`DeviceHandle.execute()` 不靠零散 event 修补，而是把顺序集中写成一条流水线：

```python title="python/tokenspeed/runtime/execution/device.py"
l2.submit_write_backs(cache_ops, prerequisite_stream=executor.execution_stream,
                      fence_stream=executor.default_stream)
executor.copy_cache_pages(copies)
zero_event = executor.zero_cache_pages(pages) if pages else None
l2.submit_load_backs(cache_ops, prerequisite_stream=executor.default_stream)
peer.execute(remote_decode)
self._receive_remote_prefill(remote_prefill, zero_event)
return self._launch_forward(planned)
```

先 store/copy 再 zero，是因为源 page 可能在本 plan 被重新授权；load 在 zero 后，是因为恢复数据应覆盖干净目标；forward 最后进入，保证新 owner 不会看见旧请求残留。所有分支都在一个方法内，review 能直接检查顺序。

### 统一 forward metadata 支撑 eager 与 graph

TokenSpeed 的统一路径并不要求 eager 和 CUDA Graph 调用同一个 Python 函数，而是要求它们读取同一组 refresh-in-place buffers。decode graph 捕获固定地址的 input/cache metadata；每轮 scheduler plan 只原地刷新真实 batch 内容，graph padding 指向 dummy slot 0。超出 capture ladder 的 batch 退回 eager，但 attention backend 仍消费相同语义的 metadata。

### sampling 与 speculation 共用一条完成规则

`_sample_and_verify()` 在无 speculation 时仍走“候选窗口为空 → 正常 sample 一个 token”的路径；有 drafter 时，target logits 与候选交给 sampling backend 验证，accept length 再决定下一轮 input。由此停止条件、grammar、logprobs 和 D2H output layout 不需要为 EAGLE/DFLASH 各复制一套。

### 服务期不应出现隐式初始化

`build_device_side()` 在 cache sizing 前预留通信 buffer，随后分配 cache、autotune、warmup sampler，并 capture graph；`HostBootstrap.enter_serving()` 调用 `mark_jit_compile_serving()` 和 sync debug guard。服务期发生新的 JIT specialization 或意外 host sync 会被监控甚至在 CI 中当作错误。这里的原则是：启动慢可以被测量和复现，第一条线上请求不能替系统做初始化。

## 设计模式

| 模式 | 位置 | 为什么用 |
| --- | --- | --- |
| Capability Object | `DeviceHandle` | 只暴露控制面需要的命名 GPU 操作 |
| Builder | `build_device_side()` | 把互相依赖的模型/cache/通信/graph 启动集中校验 |
| Facade | `ModelExecutor` | 向 host 隐藏 model runner、backend、drafter 组合 |
| Strategy | `SamplingBackend`、`AttentionBackend`、`Drafter` | 配置替换实现而不复制 forward 主链 |
| Capture-Replay | `ForwardStepRunner` | 用固定地址 metadata 复用 CUDA Graph |

## 模块间交互

上游 `HostDataPlane` 负责把 wire/scheduler 值对象变成 `PlannedForward`；下游 model/layer 通过 `ForwardContext` 读取本轮视图，Kernel 通过 public API 调度。L2 与 PD executor 也挂在 `DeviceHandle` 后面，因为它们会访问 GPU cache memory，必须与模型 forward 共享 stream ordering。

## 扩展方式

新增一种 forward 行为，优先作为 `ForwardContext` 字段、backend capability 或 drafter 组件加入 `_forward_step()`，不要新增 role-specific executor。新增运行期 GPU 操作时，要判断它是 startup-only 还是每轮能力：前者留在 builder，后者才扩展 `DeviceHandle`，并明确它相对 cache copy、zero、transfer 与 forward 的顺序。
