---
source:
  type: "源码解读"
  project: "TokenSpeed"
  url: "https://github.com/lightseekorg/tokenspeed"
title: "Kernel 注册与选择系统"
date: "2026-11-09T23:53:34+08:00"
category: [AI, Infra, Inference, TokenSpeed, CodeWiki, "main-2026-11"]
contentType: "CodeWiki"
tags: ["TokenSpeed", "GPU Kernel", "Triton", "CuTe DSL", "Registry", "Autotune"]
description: "解读 tokenspeed-kernel 的分层 API、KernelSpec 注册表、capability/format/trait 过滤、priority 排序与数值验证体系。"
readingTime: "18 min"
aiModel: "GPT-5 Codex"
reviewed: false
---

> [← 返回概览](/vibe-reading/articles/AI/Infra/Inference/TokenSpeed/CodeWiki/main-2026-11/00-overview)

---

## 模块定位

`tokenspeed-kernel` 是 TokenSpeed runtime 的唯一 Kernel package 边界。它把 attention、GEMM、MoE、normalization、sampling、KV cache 等算子暴露成平台无关 public API；具体实现可以来自 Triton、CuTe DSL、Gluon、vendor library 或 out-of-tree plugin，但 runtime call site 不按厂商写分支。

独立 package 的价值有两层：工程上它可以单独安装、测试、benchmark；架构上它把“选择哪个实现”从模型和执行器中拿走，避免 `if sm100`、`if amd`、`import flashinfer` 散落在热路径。

## 模块架构

![tokenspeed-kernel 的 API、registry、selection 与实现分层](/vibe-reading/images/articles/tokenspeed-internals/05-kernel-architecture.svg)

public API 位于 `ops/<family>/__init__.py`，每个 solution 用 `@register_kernel` 注册 `KernelSpec`。spec 同时描述 operator identity、features、hardware capability、role-indexed `FormatSignature`、shape/behavior traits、priority band 和可选 weight preprocessor。`KernelRegistry` 保存 spec 与 callable；`select_kernel()` 完成过滤、排序和 cache。

`numerics/torch/` 为每个 family 提供 PyTorch ground truth，`benchmark/` 复用 registration metadata 做设备计时。插件也只能注册到同一 registry，因此不会绕过格式、能力和优先级契约。

## 调用链路

![select_kernel 从调用参数到 SelectedKernel 的流水线](/vibe-reading/images/articles/tokenspeed-internals/05-kernel-selection.svg)

调用者给出 `family`、`mode`、完整 `FormatSignature`、required features 和 traits。selector 先解析环境变量/context/call-site override；正常路径按 platform capability、format、solution 过滤，再检查 trait 与 shape bounds，最后用 oracle score 和 priority 做字典序排名。结果封装为可调用的 `SelectedKernel` 并按完整 key 缓存，后续热路径只做 dict lookup。

<details>
<summary>方法速查表</summary>

| 方法 | 一行职责 | 关键设计决策 |
| --- | --- | --- |
| `register_kernel()` | decorator → `KernelSpec` + callable | 实现必须声明 contract，不靠文件名猜 |
| `KernelRegistry.register()` | 插入并按 operator 建索引 | 重注册支持 plugin override，并清 selection cache |
| `select_kernel()` | 过滤、排序、缓存 winner | override 也不能绕过 required feature |
| `spec_matches_shape_traits()` | 检查 exact/alignment/min/max/MNK predicate | 形状适用性是硬门槛 |
| `resolve_kernel_override()` | 合并 env/context/call-site override | 环境变量优先，便于部署诊断 |
| `explain_selection()` | 展示 matched/filtered candidates | 让“为什么选它”可观测 |
| `KernelPlan.select()` | 初始化期固定 batch-invariant leaf | CUDA Graph 不在运行期重新排名 |

</details>

## 核心实现

### KernelSpec 是可执行实现的完整声明

```python title="tokenspeed-kernel/python/tokenspeed_kernel/registry.py"
@dataclass(frozen=True)
class KernelSpec:
    name: str
    family: str
    mode: str
    features: frozenset[str] = frozenset()
    solution: str = ""
    capability: CapabilityRequirement = field(default_factory=CapabilityRequirement)
    format_signatures: frozenset[FormatSignature] = frozenset()
    traits: dict[str, frozenset[Any]] = field(default_factory=dict)
    priority: int = int(Priority.PERFORMANT) + 2
```

capability 决定 vendor/arch/device feature，format signature 决定 q/k/v/weight 等角色的 storage/compute/layout，traits 决定 head dim、GQA factor、shape bounds 或 graph feature。三者分开，是因为“硬件能运行”“数据格式兼容”和“这个 shape 值得/允许运行”不是同一件事。

### priority band 给插件留出稳定覆盖空间

priority 不是任意大整数：`REFERENCE=0`、`PORTABLE=4`、`PERFORMANT=8`、`SPECIALIZED=12`、`PLUGIN=16`，总范围 `[0, 20)`。先做 capability/format/trait 硬过滤，再在合法候选中比较 oracle 与 priority。插件最高 band 让外部实现无需审计每个内置数字就能覆盖默认实现，同时不能让不兼容 Kernel 靠高分穿过门槛。

### override 是调试工具，不是关闭类型检查

override 可跳过 platform、format signature 和 trait ranking，以便强制比较实现；但 required `features` 仍必须满足。feature 表示 facade 依赖的调用语义或参数，例如 paged/cache/graph 能力，缺少它的 Kernel 连函数契约都不成立，因此 selector 会明确拒绝，而不是让错误延迟到 launch。

### KernelPlan 把动态选择移出 graph 热路径

普通 `select_kernel()` 可以按本次 traits 选择；对要求 batch invariance 的调用，`KernelPlan.select()` 在初始化期按静态几何选定 leaf，运行时只验证 input contract。CUDA Graph capture 也只接受声明 `cuda_graph` feature 的 leaf。这样 batch 变化不会让同一 graph 突然换成另一个 callable 或触发新编译。

### numerics 与编译行为都是 contract

reference implementation 不是“慢速 fallback”而已，它是统一 ground truth。Kernel 测试用 dtype-aware tolerance 比对 reference；compile monitor 在 startup 之后记录 Triton/CuTe 编译，并能指出哪个参数不断产生新 specialization。runtime-scaled token/request/page index 还要求 int64 offset 或 host bound assertion，防止大上下文下 i32 乘法静默回绕。

## 设计模式

| 模式 | 位置 | 为什么用 |
| --- | --- | --- |
| Registry | `KernelRegistry` | 统一管理内置、vendor 与 plugin leaf |
| Strategy | `select_kernel()` | 同一 public API 动态选择实现 |
| Specification | `KernelSpec` | 把适用条件声明成可过滤数据 |
| Flyweight / Cache | `_selection_cache` | 相同 contract 的热路径复用 winner |
| Oracle | `SelectionOracle` | family 可插入领域评分而不重写 selector |
| Reference Model | `numerics/torch/` | 每个优化实现共享正确性基准 |

## 模块间交互

runtime 只能 import `tokenspeed_kernel.ops.<family>` public API、`select_kernel()` 或 `KernelPlan`，不能直接依赖特定 solution。模型加载阶段可使用 spec 的 `weight_preprocessor` 生成实现所需布局；执行期 `SelectedKernel` 直接调用 leaf。AMD/NPU package 与第三方实现都通过注册进入同一系统。

## 扩展方式

新增实现时放入 `ops/<family>/<solution>`，声明最窄 capability/signature/traits，选择最低合适 priority band，并添加 reference comparison、编译 specialization 和大 offset 测试。新增 operator family 时先设计稳定 public API 与 reference，再接注册实现；不要先写厂商 Kernel 再让 runtime 按其私有签名适配。
