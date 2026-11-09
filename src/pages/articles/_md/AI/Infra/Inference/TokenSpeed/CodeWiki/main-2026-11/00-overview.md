---
source:
  type: "源码解读"
  project: "TokenSpeed"
  url: "https://github.com/lightseekorg/tokenspeed"
title: "Overview"
date: "2026-11-09T23:53:34+08:00"
category: [AI, Infra, Inference, TokenSpeed, CodeWiki, "main-2026-11"]
contentType: "CodeWiki"
tags: ["TokenSpeed", "LLM 推理", "Rust", "C++", "Python", "GPU Kernel", "PD 分离"]
description: "从 Rust 控制面、C++ 有限状态机调度器、Python 执行面与可插拔 Kernel 系统出发，解读 TokenSpeed 面向 agentic workload 的高性能推理架构。"
readingTime: "30 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> **版本** main-2026-11 · **解读基线** commit [`89dffb75`](https://github.com/lightseekorg/tokenspeed/commit/89dffb75483c31d08fdada7d6928ac045676e312)（2026-11-09，开发分支快照，无 release tag）· **协议** MIT · **语言** Python ≥ 3.11 / Rust / C++ / CUDA · **代码量** ~67.7 万行第一方源码（排除测试与 third-party）· **仓库** [GitHub](https://github.com/lightseekorg/tokenspeed)

---

## 总览

### 项目简介

TokenSpeed 是 LightSeek Foundation 面向 **agentic workload** 设计的 LLM 推理引擎。它追求的不只是单次 benchmark 的峰值吞吐，而是工具调用、长上下文、多轮会话和推测解码并存时，仍能把控制决策、KV Cache 生命周期与 GPU 前向稳定地流水化。

项目最鲜明的取舍是把一个传统 Python 推理引擎拆成三个职责明确的平面：Rust 控制线程运行事件循环和跨 rank 协议；C++ 调度器用 `std::variant` 有限状态机管理请求与缓存资源；Python forward 线程保留模型、Attention、采样和实验性算法的迭代速度。GPU Kernel 又被抽成独立包，通过 registry 和 capability/trait 选择器接入 NVIDIA、AMD 与 NPU 实现。

**项目边界**：TokenSpeed 负责模型加载、请求调度、分布式推理、KV Cache 与算子执行，并通过 SMG 暴露 OpenAI 兼容服务。它不负责模型训练，也不把 HTTP/tokenization 工作塞进引擎热路径；常规服务由 SMG gateway 承担前端协议，`ts-host` 只接收 msgpack wire 上已经结构化的请求。

### 功能矩阵

| 特性 | 实现位置 | 说明 |
| --- | --- | --- |
| OpenAI 兼容服务 | `python/tokenspeed/cli/serve_smg.py` | `ts serve` 同时拉起 SMG gateway 与 headless engine |
| Rust 控制面 | `tokenspeed-engine/crates/ts-control/` | 请求接入、每轮同步、输出流、控制操作与调度反馈 |
| C++ FSM 调度 | `tokenspeed-scheduler/csrc/` | 请求状态、缓存所有权、prefill/decode/PD/retraction 统一规划 |
| Python 执行面 | `python/tokenspeed/runtime/execution/` | 模型前向、CUDA Graph、推测解码、采样和热更新 |
| 多组 KV Cache | `runtime/layers/attention/kv_cache/` | Full、SlidingWindow、State 三类缓存共享统一规划与 arena |
| 可插拔 Kernel | `tokenspeed-kernel/python/tokenspeed_kernel/` | public API、registry、selection、numerics 与 benchmark |
| PD / EPD 分离 | `runtime/pd/`、`tokenspeed-engine/crates/ts-pd/` | Mooncake 传输 KV 或多模态 embedding |
| L2 / L3 缓存 | `runtime/cache/`、`crates/ts-l3/` | Device → Host → Mooncake 的异步全局缓存层级 |
| 多维并行 | `runtime/distributed/` | attention TP/DP/KVP/QCP、dense TP、MoE TP/EP、PP |
| 推测解码 | `runtime/execution/drafter/` | EAGLE、DFLASH、DSpark、树形 speculation 共享统一 forward path |

### 技术栈

| 依赖 | 类型 | 用途 |
| --- | --- | --- |
| Rust + Tokio + PyO3 | 核心 | `ts-host`、控制面事件循环、wire、collective、PD/L3 executor |
| C++20 + nanobind | 核心 | 请求 FSM、KV Cache 协调器与调度 plan，内嵌进 `ts-host` |
| Python 3.11+ + PyTorch | 核心 | 模型执行、分布式通信、CUDA Graph 与权重加载 |
| `tokenspeed-kernel` | 核心 | Attention、GEMM、MoE、sampling、cache 等统一算子边界 |
| msgspec / msgpack + ZMQ | 核心 | SMG/Dynamo 与 engine 间的结构化请求、输出与控制消息 |
| Mooncake | 可选 | PD/EPD 设备传输与共享 L3 KV 对象存储 |
| Triton / CuTe DSL / Gluon | 核心 | 跨硬件或硬件特化的 JIT Kernel |
| xgrammar | 可选 | 结构化输出与 grammar-constrained decoding |

### 顶层上下文图

![TokenSpeed 顶层架构：前端、控制面、调度器、执行面与 Kernel](/vibe-reading/images/articles/tokenspeed-internals/architecture.svg)

TokenSpeed 的关键不是“Rust 比 Python 快”，而是**让不同频率、不同正确性约束的工作落在合适的所有者上**。微秒级的 round planning 留在不持有 torch 对象的 Rust/C++ 控制面；GPU work 只能经 `DataPlane` 进入一个 FIFO forward thread；模型和 Kernel 仍由 Python 组织，但控制线程拿不到 `ModelExecutor`、cache pool 或任意闭包，因此无法意外触发 CUDA。

---

## 快速上手

最短路径是安装 nightly wheel，启动一个 OpenAI 兼容服务：

```bash title="终端"
python -m pip install --upgrade tokenspeed \
  --extra-index-url https://lightseek.org/whl/nightly

tokenspeed serve openai/gpt-oss-20b \
  --host 0.0.0.0 \
  --port 8000 \
  --tensor-parallel-size 1
```

用 OpenAI SDK 验证端到端路径：

```python title="verify_tokenspeed.py"
from openai import OpenAI

client = OpenAI(api_key="EMPTY", base_url="http://localhost:8000/v1")
response = client.chat.completions.create(
    model="openai/gpt-oss-20b",
    messages=[{"role": "user", "content": "Say hello in one sentence."}],
    max_tokens=32,
)
print(response.choices[0].message.content)
```

源码环境的最低验证是 `tokenspeed env` 与 `tokenspeed serve --help`；真正启动模型需要受支持的 NVIDIA/AMD/NPU 环境、模型权重和与 wheel 对应的 Kernel 包。

---

## 架构设计解析

### 系统架构

TokenSpeed 采用“**协议与生命周期下沉，模型创新留在 Python，算子实现继续外置**”的分层方式。Rust `EventLoop` 持有 scheduler、frontend 和 output processor；C++ `Scheduler` 返回只包含值语义的 `ExecutionPlan`；Python `HostDataPlane.execute()` 把 plan 翻译成 `PlannedForward`，交给 `DeviceHandle.execute()`；最终 `ModelExecutor` 和 Attention backend 只通过 `tokenspeed-kernel` public API 选择硬件实现。

| 架构层 | 包含目录 | 层职责（为什么存在） |
| --- | --- | --- |
| Gateway / CLI | `python/tokenspeed/cli/` | 把 HTTP、tokenization 与 engine 热路径隔离 |
| 原生控制面 | `tokenspeed-engine/crates/ts-control/`、`ts-host/` | 保持 round planning 可预测，协调所有 rank |
| 调度与缓存所有权 | `tokenspeed-scheduler/csrc/` | 让请求状态与资源生命周期在类型系统中绑定 |
| Python 执行面 | `runtime/engine/rust_host.py`、`runtime/execution/` | 把 plan 落成异步 GPU 工作，保留研究迭代速度 |
| 模型与 Attention | `runtime/models/`、`runtime/layers/` | 组织模型结构、cache recipe 与 attention backend |
| Kernel 系统 | `tokenspeed-kernel/` | 用统一 API 和 registry 屏蔽厂商及实现差异 |
| 传输与存储 | `runtime/pd/`、`runtime/cache/`、`ts-pd`、`ts-l3` | 把 KV/embedding 跨节点和跨层级移动 |

### 设计模式

| 模式 | 位置 | 为什么用 |
| --- | --- | --- |
| Actor / 双线程所有权 | `EventLoop` + `PythonDataPlane` | 控制线程不持有 GPU 对象，forward thread 串行拥有 CUDA 操作 |
| 类型状态机 | `fsm::State` in `csrc/fsm/states.h` | 状态携带资源，转移状态即转移所有权，避免成对清理遗漏 |
| Command / Plan | `ExecutionPlan` in `csrc/scheduler/execution_plan.h` | 调度只生成值对象，执行面按固定顺序消费 |
| Facade | `DeviceHandle` in `execution/device.py` | 控制面只能调用命名操作，不能穿透到 executor/cache pool |
| Registry + Strategy | `KernelRegistry` / `select_kernel` | 同一算子按 platform、format、trait、priority 选择实现 |
| Recipe / Builder | `CacheRecipe.setup()`、`build_device_side()` | 把复杂启动约束集中验证，运行期只读冻结后的 contract |
| RAII | `CacheBlockRef`、`StorageLease`、Rust guard | 请求异常、panic 或 early return 时资源仍按生命周期释放 |

### 核心概念

#### 核心对象

| 对象 | 含义 | 生命周期 | 主要关系 |
| --- | --- | --- | --- |
| `EventLoop` | 一个 engine rank 的控制面 | `ts-host` 进程全生命周期 | 每轮调用 scheduler、frontend 与 data plane |
| `Request` + `fsm::State` | 请求及其类型化状态 | submit → finished | 状态内持有 `ForwardResources`、lease 与 cache refs |
| `ExecutionPlan` | 一轮确定后的所有工作 | 单个 round | 含 forward、cache ops、remote streams 与 aborts |
| `DeviceSpecs` | 控制面可读的纯值事实 | 启动后常驻 | cache geometry、能力、spec 宽度，不含设备句柄 |
| `DeviceHandle` | 运行期唯一 GPU 能力面 | forward thread 生命周期 | 固定顺序执行 copy/zero/transfer/forward |
| `CacheArena` | KV Cache 内存与 contract 的唯一所有者 | 模型生命周期 | 多个 `CachePool` 只是它的 typed view |
| `KernelSpec` | Kernel 的 capability/format/trait 声明 | 注册后进程常驻 | 由 `KernelRegistry` 收集，`select_kernel` 选择 |

#### 核心抽象

| 抽象 | 定义位置 | 实现/使用者 | 注册或构造方式 |
| --- | --- | --- | --- |
| `DataPlane` trait | `ts-control/src/event_loop.rs` | `PythonDataPlane` | `ts-host` 启动 forward thread |
| `fsm::State` variant | `tokenspeed-scheduler/csrc/fsm/states.h` | 13 个具体状态 | 事件触发 move-only 状态转换 |
| `AttentionBackend` | `runtime/layers/attention/backends/base.py` | paged/state/specific backends | 配置与 Kernel capability 选择 |
| `CacheRecipe` | `kv_cache/recipes/base.py` | 不同模型/attention 家族 recipe | `group → pack → bind` 单流水线 |
| `KernelSpec` | `tokenspeed_kernel/registry.py` | Triton/CuTe/Gluon/vendor wrappers | `@register_kernel(...)` |

---

## 代码目录

```text title="TokenSpeed 关键目录"
tokenspeed/
├── python/tokenspeed/
│   ├── cli/                         # ts CLI 与 SMG 编排
│   └── runtime/
│       ├── engine/                  # Rust host 的 Python bootstrap / data plane
│       ├── execution/               # DeviceHandle、ModelExecutor、CUDA Graph
│       ├── layers/attention/        # Attention backend 与 KV Cache recipe
│       ├── models/                  # 模型适配与 registry
│       ├── distributed/             # 多维并行与通信
│       ├── pd/                      # PD 传输配置与设备 fence
│       └── cache/                   # Host L2 / Mooncake L3
├── tokenspeed-engine/crates/
│   ├── ts-host/                     # 原生 rank 进程
│   ├── ts-control/                  # Rust EventLoop
│   ├── ts-wire/                     # msgpack schema
│   ├── ts-pd/                       # PD transfer peer
│   └── ts-l3/                       # Host-only L3 executor
├── tokenspeed-scheduler/csrc/       # C++ FSM、scheduler、cache coordinator
├── tokenspeed-kernel/               # Kernel registry、ops、numerics、benchmark
├── tokenspeed-kernel-amd/           # AMD 特化实现
├── tokenspeed-kernel-npu/           # NPU 实现
├── tokenspeed-mla/                  # MLA 专用实现
├── test/                            # runtime / CLI / system / benchmark 测试
└── docs/design/                     # 架构不变量与设计契约
```

仓库不是“一个 Python package 加若干扩展”：`tokenspeed-engine` 与 `tokenspeed-scheduler` 是请求热路径的原生所有者，`python/tokenspeed` 是 GPU 数据面，`tokenspeed-kernel` 又能独立安装。理解这三个发布边界，才能读懂代码为什么频繁强调 wire conformance、runtime contract 和不能越界 import。

---

## 模块地图

![TokenSpeed 模块依赖关系](/vibe-reading/images/articles/tokenspeed-internals/module-dependencies.svg)

静态依赖方向大体向下，但运行时反馈形成闭环：scheduler 产生 plan，data plane 异步发起 GPU work，forward result 再回到 `EventLoop`，由 scheduler 的 `advance()` 统一改变状态。这个反馈点是显式的，不允许 Attention backend 或 model 自己修改请求生命周期。

| 模块 | 职责 | 核心入口 | 为什么独立 | 深入阅读 |
| --- | --- | --- | --- | --- |
| 原生控制面 | wire、round、跨 rank 同步、输出与控制操作 | `EventLoop::round()` | 必须在 GPU 阻塞之外保持微秒级决策与一致性 | [原生控制面](/vibe-reading/articles/AI/Infra/Inference/TokenSpeed/CodeWiki/main-2026-11/01-native-control-plane) |
| 调度与缓存 FSM | 请求状态、admission、retraction、cache 所有权 | `Scheduler::NextExecutionPlan()` | 用 C++ 类型系统保证复杂资源生命周期 | [调度与缓存 FSM](/vibe-reading/articles/AI/Infra/Inference/TokenSpeed/CodeWiki/main-2026-11/02-scheduler-cache-fsm) |
| Python 执行面 | plan 落地、stream 顺序、模型前向、采样 | `DeviceHandle.execute()` | 快速迭代算法，但只能通过窄能力面接触 GPU | [Python 执行面](/vibe-reading/articles/AI/Infra/Inference/TokenSpeed/CodeWiki/main-2026-11/03-python-execution-plane) |
| 模型与 Attention | 模型适配、prologue、backend、cache recipe | `PagedAttention.forward()` | 模型语义与物理缓存/Kernels 解耦 | [模型与 Attention](/vibe-reading/articles/AI/Infra/Inference/TokenSpeed/CodeWiki/main-2026-11/04-model-attention-cache) |
| Kernel 系统 | 注册、能力过滤、排序、numerics、benchmark | `select_kernel()` | 让多硬件和多实现不污染 runtime call site | [Kernel 系统](/vibe-reading/articles/AI/Infra/Inference/TokenSpeed/CodeWiki/main-2026-11/05-kernel-registry-selection) |
| 分布式与多级缓存 | TP/DP/PP/EP、PD/EPD、L2/L3 | `build_host_peer()` / `l3_settings()` | 传输和存储有独立异步生命周期，不能塞进 forward | [分布式与多级缓存](/vibe-reading/articles/AI/Infra/Inference/TokenSpeed/CodeWiki/main-2026-11/06-distributed-pd-storage) |

---

## 运行时行为

### 启动流程

`ts serve` 并不是直接 import 一个 Python engine。它先把前端与引擎参数拆开，再拉起 SMG 和一个 headless engine；engine launcher 按 rank 启动 `ts-host`，后者嵌入 CPython、构造 `HostBootstrap`，再把 C++ scheduler module 注册进内嵌解释器。

```text title="启动调用链"
tokenspeed.cli.__main__.main()
└─ run_smg_from_args()                         # cli/serve_smg.py
   ├─ spawn_gateway()                          # SMG: HTTP/tokenize/render
   └─ launch_scheduler_headless()              # runtime/entrypoints/engine.py
      └─ start_rust_host() × rank              # runtime/engine/rust_host.py
         └─ ts-host::serve()                   # crates/ts-host/src/main.rs
            ├─ rust_host.bootstrap()
            │  └─ HostBootstrap.__init__()
            │     ├─ build_device_side()
            │     └─ Scheduler(scheduler_config)
            ├─ Mesh::connect() + EngineTransport::connect()
            └─ EventLoop::run()
```

### 核心运行流程

三条链路共同说明 TokenSpeed 的统一路径：普通请求、PD 请求和 Host/L3 cache 命中都进入同一个 scheduler plan，而不是各维护一套执行循环。

#### 请求链路：Gateway 到 token stream

![TokenSpeed 单轮请求数据流](/vibe-reading/images/articles/tokenspeed-internals/data-flow.svg)

SMG 把请求编码成 `EngineRequest`；replica 首 rank 接收后 relay 给同组 rank；scheduler 根据 FSM 和 cache facts 生成 `ExecutionPlan`；forward thread 把它变成 `ForwardContext`，模型与 sampler 输出 token；控制线程在 `complete()` 取得 D2H 结果，再由 `OutputProcessor` 形成流式输出。跨语言边界传的是 schema/plan/result，不传模型对象。

#### 缓存链路：Device、Host 与 L3

请求 admission 先探测 Device/Host prefix；必要时 C++ scheduler 生成 `StorageQueryOp` / `StorageGetOp`，Rust `ts-l3` 在 Host-only worker 上完成 Mooncake I/O，结果从 round head 回灌 scheduler。最终 H2D 仍由 `DeviceHandle.execute()` 的同一 cache-op 顺序完成，L3 不创造“同步缓存模式”。

#### PD 链路：Prefill 与 Decode 分工

Prefill 节点把 prompt 的 KV 写入自己的 cache arena；scheduler 产生 `remote_decode` stream，forward thread 在相关 CUDA work 之后通知 `ts-pd`；Decode 节点通过 Mooncake 把数据落到已 admission 的目标 pages，再进入普通 decode forward。remote stream 即使本轮没有本地 batch 也必须发出，因此它是 plan 的一等成员，而不是 forward 的附属逻辑。

### 请求状态流

![TokenSpeed 请求 FSM](/vibe-reading/images/articles/tokenspeed-internals/request-state-flow.svg)

`fsm::State` 明确列出 `Bootstrapping`、`Submitted`、`Prefetching`、`Prefilling`、`RemotePrefilling`、`PrefillAwaitingResult`、`PrefillDone`、`Decoding`、`PdTransferring`、`Retracted`、`Restoring`、`Finishing`、`Finished`。状态不只是枚举：`ForwardResources` 把 cache block、request-pool slot、prefix progress 与 `results_in_flight` 打包成 move-only 所有权，状态转换必须整体搬运。

---

## 典型修改场景

#### 新增一种模型或 Attention 形态

- 在 `runtime/models/` 实现模型，并从模块导出 `EntryClass`；`runtime/models/registry.py` 会扫描模型包，以类名建立 architecture 映射。
- 在 `runtime/layers/attention/configs/` 声明 Attention 组件；若缓存几何不同，在 `kv_cache/recipes/` 增加 recipe。
- 只通过 `PagedAttention`/backend 和 `tokenspeed-kernel` public API 接入算子，不在模型里直接管理 KV pages。
- 对应测试优先看 `test/runtime/test_model_*`、`test/runtime/test_paged_attention_prologue.py`。

#### 新增一个 Kernel backend

- 在 `tokenspeed-kernel/python/tokenspeed_kernel/ops/<family>/<solution>.py` 实现并用 `@register_kernel` 声明 capability、signature 与 traits。
- 用 `numerics/torch/` reference 做正确性基线，在 `tokenspeed-kernel/test/<vendor>/` 放厂商测试。
- 若 runtime 需要新行为，先扩展 family public API，而不是从 `python/tokenspeed/` 直接 import 特定 solution。

#### 改变调度或缓存策略

- 先修改 `docs/design/scheduler.md` 或 `cache-concepts.md` 中对应不变量。
- 在 `tokenspeed-scheduler/csrc/scheduler/operations/` 和 `cache/coordinator/` 修改 plan 生成与资源所有权。
- 若 `ExecutionPlan`/wire schema 改变，同步更新 Rust bridge、Python adapter 与 fixture conformance tests。
- 对应测试位于 `tokenspeed-scheduler/tests/cpp/`、`tokenspeed-engine/crates/ts-wire/tests/` 和 `test/runtime/`。

---

## 测试体系

```text title="测试分层"
test/
├── runtime/                    # Python 执行、cache、attention、PD 行为
├── cli/                        # CLI 与参数分流
├── ci_system/                  # 真机模型服务与多节点脚本
└── *_benchmark/               # agentic/长上下文/单请求基准
tokenspeed-scheduler/tests/cpp/ # C++ FSM、cache coordinator、scheduler
tokenspeed-engine/crates/*/tests/ # Rust wire、collective、L3、PD
tokenspeed-kernel/test/         # Kernel numerics、选择、编译与厂商测试
tokenspeed-mla/tests/           # MLA 专项
```

TokenSpeed 的设计文档与测试共同充当契约：例如 wire fixture 做 Python↔Rust 字节级往返；slot-state 测试检查 retraction 是否遗漏 slot-sized tensor；Kernel 测试不仅比数值，还限制服务期 JIT 重编译和 runtime-scaled offset 的 int32 溢出。

---

## 阅读源码推荐路线

- **第一遍：看进程与线程边界**：`python/tokenspeed/cli/__main__.py` → `cli/serve_smg.py` 的 `run_smg_from_args()` → `runtime/entrypoints/engine.py` 的 `launch_scheduler_headless()` → `tokenspeed-engine/crates/ts-host/src/main.rs` 的 `serve()`。
- **第二遍：追一个 round**：`ts-control/src/event_loop.rs` 的 `EventLoop::round()` / `plan_and_dispatch()` → `tokenspeed-scheduler/csrc/scheduler/scheduler.cpp` 的 `NextExecutionPlan()` → `runtime/engine/rust_host.py` 的 `HostDataPlane.execute()`。
- **第三遍：进入 GPU 数据面**：`runtime/execution/device.py` 的 `DeviceHandle.execute()` → `model_executor.py` 的 `execute_forward_op()` / `_forward_step()` → `model_runner.py` 的 `forward()`。
- **第四遍：理解缓存与算子边界**：`kv_cache/recipes/base.py` 的 `CacheRecipe.setup()` → `kv_cache/arena.py` 的 `CacheArena` → `tokenspeed_kernel/registry.py` 的 `register_kernel()` → `selection.py` 的 `select_kernel()`。

---

## 附录

| 术语 | 含义 |
| --- | --- |
| control plane | Rust/C++ 侧请求生命周期与 plan 决策，不触发 GPU work |
| data plane | Python forward thread 及其持有的模型、cache、CUDA stream |
| LCM block | 多个 cache group 的共同调度粒度，不等同固定 token page |
| PD / EPD | Prefill-Decode / Encode-Prefill-Decode 分离 |
| retraction | 在容量压力下保存请求 tail/slot state、释放 Device 资源，之后 restore |
| prologue | Attention projection 与 core attention 之间的 norm/RoPE/量化/KV write 单入口 |

---

## 相关阅读

- [vLLM 源码解读](/vibe-reading/articles/AI/Infra/Inference/vLLM/CodeWiki/0.27.1/00-overview) — **方法论镜像**·对比 Python V1 引擎的调度、PagedAttention 与多进程执行
- [SGLang 源码解读](/vibe-reading/articles/AI/Infra/Inference/SGLang/CodeWiki/0.5.18/00-overview) — **同基准对照**·对比另一条生产推理 runtime 与 cache 管理路线
- [FlashInfer 源码解读](/vibe-reading/articles/AI/Infra/Inference/FlashInfer/CodeWiki/0.6.17/00-overview) — **背景知识**·理解 TokenSpeed Kernel registry 所封装的高性能算子生态
- [TensorRT-LLM 源码解读](/vibe-reading/articles/AI/Infra/Inference/TensorRT-LLM/CodeWiki/1.3.0/00-overview) — **同基准对照**·对比原生 runtime、executor 与 kernel 特化策略
