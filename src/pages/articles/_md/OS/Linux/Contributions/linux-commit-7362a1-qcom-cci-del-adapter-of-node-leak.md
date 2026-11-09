---
title: "修复 qcom-CCI 中 i2c_del_adapter 清零 of_node 引发的引用泄漏"
source:
  project: "Linux"
  type: "commit"
  id: "7362a1"
  url: "https://github.com/torvalds/linux/commit/7362a1553eb09a8cdf8be7e509bd5309a8342486"
  prType: "fix"
date: "2026-10-10T23:21:03+08:00"
category: ["OS", "Linux", "Contributions"]
contentType: "Contributions"
tags: ["Linux Kernel", "I2C", "Qualcomm CCI", "Device Tree", "of_node", "引用计数", "Memory Leak", "i2c_del_adapter", "devm", "devres", "Contributions"]
description: "qcom-CCI 的 cci_probe/cci_remove 把 of_node_put 放在 i2c_del_adapter() 之后，但后者末尾会 memset 清零 adap->dev、连带把 of_node 清成 NULL，使 put 变空操作、引用泄漏。v1 用快照指针修（同 i2c-mux / mtd），review 指出该写法脆弱，v2 改为 devm action：注册时把指针捕获进 devres、彻底隔离 memset，合入 master（v7.3-rc4）。"
readingTime: "14 min"
aiModel: "Claude Opus 5"
reviewed: false
---

> **patch** [v1 · 20260815](https://lore.kernel.org/linux-i2c/20260815140931.53297-1-dragonliu2018@gmail.com/) · [v2 · 20260818](https://lore.kernel.org/r/20260818175750.4205-1-dragonliu2018@gmail.com/) · **commit** [7362a155](https://github.com/torvalds/linux/commit/7362a1553eb09a8cdf8be7e509bd5309a8342486) · **首发版本** v7.3-rc4 · **变更行数** +11 行 · **合并时间** 2026-09-20

---

## 背景

`drivers/i2c/busses/i2c-qcom-cci.c` 的 Qualcomm CCI I2C 驱动里，`cci_probe()` / `cci_remove()` 会在清理路径上对每个已注册的 master 调用 `i2c_del_adapter()` 摘除 adapter，紧跟一句 `of_node_put()` 归还 device tree 节点引用。这两句原本看着天衣无缝——`of_node_get()` 在探测时取引用、`of_node_put()` 在摘除时还，对称、配平。

问题出在一个**不显眼的副作用**：`i2c_del_adapter()` 在末尾会用 `memset(&adap->dev, 0, sizeof(adap->dev))` 把整个 `adap->dev` 清零（由 commit `bd4bc3dbded9` 引入）。于是紧跟在它后面的 `of_node_put(cci->master[i].adap.dev.of_node)` 读到的是刚被清成 `NULL` 的 `of_node`——`of_node_put(NULL)` 是空操作，**注册时取的那份引用永远放不回去**，每次清理已注册 adapter、每次卸载都泄漏一个 `device_node`。

这一漏洞其实是被 commit `02a4a69667a2`（"i2c: qcom-cci: don't put a device tree node before i2c_add_adapter()"）**带进来的**：那个补丁在同一次改动里加上了 `of_node_get()` 和配对的 `of_node_put()`，却把 put 放在了 `i2c_del_adapter()` 之后，于是自该修复引入起 bug 就在。本 patch 把它收口。

收口经历了两个版本。v1（2026-08-15）按现成范例做：在调 `i2c_del_adapter()` 前把指针快照到局部变量——mtd 的 `del_mtd_device()`（commit `56570bdad5e3`）、i2c-mux 的 `i2c_mux_del_adapters()` 都是这套写法。reviewer Konrad Dybcio（Qualcomm）认可修复本身，但指出这个写法**脆弱**：迟早有人（或某个 bot）带着「简化」之名把快照撤掉、bug 复活，建议改用 devm action。v2（2026-08-18）照此重构：**在注册时就把指针捕获进 devres，让 put 由 devres 框架在 probe 失败和驱动卸载时统一执行**——指针从被清零的结构体里搬走，`memset` 再也够不着它。v2 拿到 Vladimir Zapolskiy（Linaro）和 Konrad Dybcio 两枚 `Reviewed-by`，由 i2c 维护者 Andi Shyti 收进 `i2c/i2c-fixes`，2026-09-20 进 master，首发于 **v7.3-rc4**，`Cc: stable` 随后触发 LTS 回溯（`# v5.17+`）。

![cci 清理路径对比：手动 put 踩 memset vs devm action](/vibe-reading/images/articles/linux-commit-7362a1-qcom-cci-del-adapter-of-node-leak/call-chain.svg)

上图把两条路径并排。改动前（红）：`of_node_get` 的引用存在 `adap->dev.of_node` 里，`i2c_del_adapter` 内部的 `memset` 把它清成 `NULL`，随后的 `of_node_put(adap->dev.of_node)` 退化成 `put(NULL)` 空操作、引用泄漏。改动后（绿，即合入的 v2）：引用的归还不再依赖 `adap->dev` 里的任何字段——`devm_add_action_or_reset` 在注册时把裸 `child` 指针存进 devres 节点，probe 失败或驱动卸载时 devres 回调 `cci_put_of_node(child)`；`i2c_del_adapter` 爱怎么 memset 都伤不到 devres 里那份指针，引用必然归还。

## 前置知识

### I2C、qcom-CCI 与设备树

- **I2C（Inter-Integrated Circuit，集成电路总线）**：一种双线串行总线，使用 SCL（Serial Clock，串行时钟线）同步传输、使用 SDA（Serial Data，串行数据线）收发数据，常用于连接处理器与传感器等低速外设。
- **qcom-CCI / CCI（Camera Control Interface，相机控制接口）**：Qualcomm 相机子系统使用的 I2C 控制器及其 Linux 驱动，负责与相机传感器等外设通信。
- **CCI Master**：CCI 控制器中一条可以独立发起 I2C 传输的主控通道。
- **I2C Adapter**：Linux I2C 子系统对一条 I2C 总线控制器的抽象。qcom-CCI 驱动把每个 CCI Master 注册为一个 Adapter，供上层设备驱动访问。
- **设备树与 `device_node`**：设备树描述硬件拓扑，`device_node` 是其中一个节点在内核中的对象，使用引用计数管理生命周期。
- **Probe**：设备与驱动匹配后执行的初始化过程，负责申请资源并注册 Adapter；如果中途失败，必须按相反顺序回滚已经取得的资源。

这里存在两类相互独立的节点引用：设备树迭代器在遍历 `child` 时临时持有一份引用；`of_node_get(child)` 又为 `adap.dev.of_node` 额外增加一份引用。前者由 scoped 迭代器归还，后者必须由与其配对的 `of_node_put()` 归还，不能因为循环结束而省略。

### `i2c_del_adapter()` 末尾会清零 `adap->dev`

这是整件事的根因。`i2c_del_adapter()`（`drivers/i2c/i2c-core-base.c`）在 `device_unregister()` 之后做了一次整块清零：

```c title="drivers/i2c/i2c-core-base.c (i2c_del_adapter, 尾部)"
 	device_unregister(&adap->dev);
 	...
 	memset(&adap->dev, 0, sizeof(adap->dev));   // 连 adap->dev.of_node 一起清成 NULL
 }
 EXPORT_SYMBOL(i2c_del_adapter);
```

这次 `memset` 由 commit `bd4bc3dbded9`（"i2c: Clear i2c_adapter.dev on adapter removal"，Jean Delvare）加入，目的是摘除后把 `adap->dev` 复位、便于复用同一个 `i2c_adapter` 结构。代价是：**任何在 `i2c_del_adapter()` 返回后再去读 `adap->dev.*` 的代码，读到的都是 0**——`of_node_put(adap->dev.of_node)` 自然读到 `NULL`。

### `of_node_put(NULL)` 是静默空操作

`of_node_put()` 内部对 `NULL` 有保护、直接返回，既不报错也不告警。所以泄漏不会崩、不会叫，只在 device tree 引用计数校验器（销毁 overlay changeset 时比对 refcount）那里被动暴露——和 mtd 那条如出一辙。

### devm（devres）：把清理动作挂到设备生命周期

devm 是内核驱动模型的**托管资源**机制：`devm_add_action_or_reset(dev, action, data)` 把「`action(data)`」登记到 `dev` 的 devres 链上，由框架保证恰好执行一次——probe 失败回退时执行已登记的动作，驱动卸载（detach）时执行登记的动作。它的 `_or_reset` 后缀意味着登记本身失败时会立即调用一次 action 兜底。

对本 bug 的关键意义在于**存储隔离**：devm action 拿到的是调用方传入的裸指针，被存进 devres 自己的节点里。`i2c_del_adapter()` 清零的是 `adap->dev`，两者是不同的存储——put 从此**不依赖任何顺序**，也不依赖 `adap->dev.of_node` 这个会被清零的字段。

这个模式在 i2c 核心里就有现成范例，而且就在埋雷的同一个文件：`i2c-core-base.c` 紧挨着 `i2c_del_adapter` 定义了 `devm_i2c_del_adapter()`（`i2c-core-base.c:1860`），用 `devm_add_action_or_reset` 把「删 adapter」本身托管化，供 `devm_i2c_add_adapter()` 使用。v2 的修法等于把同一思路用到了 of_node 引用上。

### `for_each_available_child_of_node_scoped()`：循环退出自动放引用

传统 `for_each_available_child_of_node(np, child)` 迭代器在**自然走完**循环时会放掉 child 引用，但中途 `break` / `return` 需要调用方手动 `of_node_put(child)`。`_scoped` 变体把 child 声明成带 `__free(device_node)` 清理属性的循环局部变量，无论从哪条路径离开循环（正常结束、break、出错 return）都自动放引用。v2 用它替换传统形式，专门覆盖「`devm_add_action_or_reset()` 在循环中途失败、`return ret` 直接跳出」的场景。

## 涉及的函数与调用链

### 函数清单（文件 : 行号，取 master 合并后版本）

| 函数 | 位置 | 在本修复里的角色 |
|------|------|------|
| `cci_put_of_node` | `i2c-qcom-cci.c:500` | 本 commit 新增的 devm action：`of_node_put(data)` 的裸包装 |
| `cci_probe` | `i2c-qcom-cci.c:505` | 探测：`_scoped` 循环（523）里 `of_node_get`（543）取引用 + `devm_add_action_or_reset`（544）登记归还；注册循环（615）`i2c_add_adapter`，失败跳 `error_i2c`（622）回退 |
| `cci_remove` | `i2c-qcom-cci.c:634` | 卸载：循环只剩 `i2c_del_adapter` + `cci_halt`，put 交给 devres |
| `i2c_del_adapter` | `drivers/i2c/i2c-core-base.c:1804` | 注销 adapter，末尾 `memset(&adap->dev,0)`（1856）——把 `of_node` 清零的元凶 |
| `devm_add_action_or_reset` | `<linux/device.h>` (devres) | 登记清理动作：probe 失败 / 驱动卸载时执行，登记失败立即执行 |
| `devm_i2c_del_adapter` | `i2c-core-base.c:1860` | 同文件里的 devm 范例：把 `i2c_del_adapter` 本身托管化 |
| `i2c_mux_del_adapters` | `drivers/i2c/i2c-mux.c:417` | v1 方案的参照：先快照 `np`（424），再 `i2c_del_adapter`，再 `of_node_put(np)` |
| `of_node_get` / `of_node_put` | `include/linux/of.h` | `device_node` 引用计数 +1 / −1；`put(NULL)` 空操作 |

### 调用链（改动前 vs 改动后）

改动前，`error_i2c` 回退与 `cci_remove` 卸载走的是同一条会泄漏的链：

```text title="改动前调用链（error_i2c / cci_remove，泄漏）"
cci_probe 失败 → error_i2c（或 cci_remove 卸载）
  └─ for each master[i] (cci 非空)
       ├─ i2c_del_adapter(&master[i].adap)            # i2c-core-base.c:1804
       │    ├─ device_unregister(&adap->dev)
       │    └─ memset(&adap->dev, 0, sizeof(adap->dev))# :1856 → adap->dev.of_node = NULL
       └─ of_node_put(master[i].adap.dev.of_node)      # 读到 NULL → 空操作 → 引用泄漏
```

改动后，put 不再出现在清理链里——它在 probe 注册时就已挂到 devres 上：

```text title="改动后调用链（配平）"
cci_probe 注册阶段（每个 master）
  ├─ master->adap.dev.of_node = of_node_get(child)     # 取引用
  └─ devm_add_action_or_reset(dev, cci_put_of_node, child)
       └─ child 裸指针存入 devres 节点（不受 adap->dev 清零影响）

probe 失败回退 / cci_remove 卸载
  └─ for each master[i] (cci 非空)
       └─ i2c_del_adapter(&master[i].adap)             # memset 随便清，devres 里的指针无关
…随后 devres 框架统一执行
  └─ cci_put_of_node(child) → of_node_put(child)       # 引用归还 → refcount 配平
```

对照 v1 快照方案的参照 `i2c_mux_del_adapters()`（`drivers/i2c/i2c-mux.c:417`）：

```c title="drivers/i2c/i2c-mux.c (i2c_mux_del_adapters, v1 参照的手动快照写法)"
 		struct device_node *np = adap->dev.of_node;   // 先快照
 		i2c_del_adapter(adap);                          // 再 del（内部 memset 清零 adap->dev）
 		of_node_put(np);                               // 用快照放引用
```

v1 的 qcom-CCI 修复与此一字不差地同构；v2 放弃了这条「在正确的时机读正确的字段」的走钢丝路线。

## 实现

合入的改动 +11/-9、单文件、四处对称：新增 devm action、注册时登记、删掉三处手动 `of_node_put()`、换 scoped 迭代器。

### 新增 devm action

```c title="drivers/i2c/busses/i2c-qcom-cci.c (新增)"
+static void cci_put_of_node(void *data)
+{
+	of_node_put(data);
+}
```

一个只调 `of_node_put(data)` 的 `void (*)(void *)` 包装——devm action 的固定签名。真正的功夫全在「何时把什么指针交给它」。

### 注册时捕获指针并登记归还

```c title="drivers/i2c/busses/i2c-qcom-cci.c (cci_probe · 探测循环)"
-	for_each_available_child_of_node(dev->of_node, child) {
+	for_each_available_child_of_node_scoped(dev->of_node, child) {
 		...
 		master->adap.dev.parent = dev;
 		master->adap.dev.of_node = of_node_get(child);
+		ret = devm_add_action_or_reset(dev, cci_put_of_node, child);
+		if (ret)
+			return ret;
```

两处配合：`of_node_get(child)` 取的那份引用，其归还动作当场登记给 devres，action 携带的是 `child` 裸指针而非 `adap->dev.of_node`——**指针从此活在 devres 节点里，不再活在会被 `memset` 抹掉的 `adap->dev` 里**。`_scoped` 迭代器保证 `devm_add_action_or_reset()` 失败、`return ret` 中途跳出循环时，迭代器持有的 child 引用也被自动放掉（`_or_reset` 自己则已把 get 的那份放掉），两层引用各自配平、不重不漏。

### 三处手动 put 全部删除

`error_i2c` 回退、`i2c_add_adapter()` 失败路径、`cci_remove()` 卸载——原来三处手动 `of_node_put()` 一并删净，清理链只剩 `i2c_del_adapter()`：

```c title="drivers/i2c/busses/i2c-qcom-cci.c (cci_probe · 注册失败路径 + error_i2c)"
 		ret = i2c_add_adapter(&cci->master[i].adap);
-		if (ret < 0) {
-			of_node_put(cci->master[i].adap.dev.of_node);
+		if (ret < 0)
 			goto error_i2c;
-		}
 	}
 ...
 error_i2c:
 	for (--i ; i >= 0; i--) {
-		if (cci->master[i].cci) {
+		if (cci->master[i].cci)
 			i2c_del_adapter(&cci->master[i].adap);
-			of_node_put(cci->master[i].adap.dev.of_node);
-		}
 	}
```

```c title="drivers/i2c/busses/i2c-qcom-cci.c (cci_remove · 卸载)"
 	for (i = 0; i < cci->data->num_masters; i++) {
 		if (cci->master[i].cci) {
 			i2c_del_adapter(&cci->master[i].adap);
-			of_node_put(cci->master[i].adap.dev.of_node);
 			cci_halt(cci, i);
 		}
 	}
```

注意一个细节：probe 失败时 devres 的执行顺序在 `cci_probe()` 返回错误**之后**——也就是说 `error_i2c` 里 `i2c_del_adapter()` 的 `memset` 发生在前、devres 回调 `cci_put_of_node(child)` 在后，顺序和改动前完全一样，但 put 读的是 devres 里那份指针、与被清零的 `adap->dev` 无关。**顺序没变，正确性却不再依赖顺序**——这正是 v2 相对 v1 的本质提升。

### v1 → v2：为什么推翻快照方案

v1 的 diff 只有 +6/-2：在 `i2c_del_adapter()` 前声明局部变量 `node = adap->dev.of_node` 快照，`of_node_put(node)` 用快照。它在功能上完全正确（i2c-mux、mtd 都靠它在跑），但正确性建立在一条**没人守护的顺序约束**上：put 必须读「del 之前的字段值」。这个约束只活在写代码那一刻的脑子里——日后任何人重排这两句、或某个 cleanup bot 把「多余」的局部变量内联回去，泄漏就悄悄回来，而且没有任何编译期/运行期能拦住它。devm action 把归还义务从「清理路径的书写顺序」转移给「devres 框架的生命周期保证」，存储隔离替代顺序依赖，这类回归从根上做不成。

## Review

review 是这条 patch 的主线剧情，也是它最终长成 v2 样子的全部原因：

- **v1（2026-08-15）**：快照方案，参照 `i2c_mux_del_adapters()` 与 mtd `56570bdad5e3`，commit message 五段写全根因。Konrad Dybcio（Qualcomm，qcom 平台 maintainer）2026-08-18 回复：*“The fix seems correct, but the way it's done is still fragile - someone/a bot will surely come around in a couple weeks with a ‘simplification’ undoing your change. Would a devm action here be a better choice?”*——修复认可、写法否决，并直接给出替代方向。
- **v2（2026-08-18）**：按建议重构为 devm action，commit message 压缩为两段（根因 + 修法），`Suggested-by: Konrad Dybcio` 入 trailer。v2 是 +11/-9 对 v1 的 +6/-2：多出的行数是新增的 `cci_put_of_node` 包装与注册时的三行 devm 登记，换来的是三处手动 `of_node_put()` 与 `struct device_node *child;` 声明（`_scoped` 迭代器内联声明）全部删净。
- **审阅链**：`Reviewed-by: Vladimir Zapolskiy`（Linaro）+ `Reviewed-by: Konrad Dybcio`（建议人本人复核）；`Cc: <stable@vger.kernel.org> # v5.17+` 触发 LTS 回溯——`02a4a69667a2` 自 v5.17 起在树，回溯窗口即从那里切。
- **合入**：i2c 维护者 Andi Shyti 收进 `i2c/i2c-fixes`，2026-09-20 进 master（commit `7362a1553eb0`），与同窗口的 at91/imx/qcom-geni DMA 释放修复同批，首发 tag **v7.3-rc4**。
- trailer `Assisted-by: Claude:claude-opus-5` 标注本修复在 AI 协助下完成（与本文 `aiModel` 字段一致）。完整贡献流程复盘见[Linux 内核贡献指南](/vibe-reading/articles/OS/Linux/Contributions/linux-kernel-contribution-guide)。

## 问题

### 为什么 `02a4a69667a2` 没被发现

因为那一句 `of_node_put(cci->master[i].adap.dev.of_node)` 在**字面上**完全正确——取的是 `adap.dev.of_node`、放的是 `adap.dev.of_node`，看着就是对称配平。它没被发现，是因为没人顺着 `i2c_del_adapter()` 往里看一层：`i2c_del_adapter()` 不只是注销设备，它还**顺手把 `adap->dev` 整块抹零**。这个副作用藏在 i2c 核心里、离 qcom-cci 驱动两层的调用之外，review 时很容易只看驱动自己的几行、默认 `i2c_del_adapter()` 是「纯净的摘除」。

把 `of_node_put` 放到 `i2c_del_adapter()` 之后，等于**先让清零发生、再去读被清零的字段**——和 mtd 的 `del_mtd_device()` 先 `memset(&mtd->dev, 0)` 再 `of_node_put(mtd_get_of_node(mtd))` 是同一类「use-after-clear」。

### 为什么最终选 devm 而不是快照

快照（v1）修的是**这一处**顺序错误；devm（v2）消灭的是**这类**顺序依赖。快照方案下，正确性要求「put 读 del 之前的值」这条约束永远不被后人触碰——没有语言机制保护它，只靠 review 记性。devm action 下，归还指针存放在 devres 节点（独立存储），清理由框架按设备生命周期统一调度，**无论清理代码怎么重排、`adap->dev` 被清成什么，引用都会被归还**。Konrad 的顾虑（「几周后某个 bot 带着简化之名撤掉你的修复」）正是针对这一点：一个需要考古上下文才能理解的 fix，扛不住时间；一个结构上无法被「简化」坏的 fix，才扛得住。

### 触发条件

只要 `error_i2c` 或 `cci_remove` 真的走到「已注册 master 的摘除」分支就会泄漏——即探测中途某个 master 注册成功后、后续步骤失败回退，以及正常卸载。对开机常驻的 device tree 节点多挂一份引用是「软泄漏」（节点本就不释放），但配合 overlay / 反复 probe-remove 的场景会真正阻碍节点回收。v1 曾单独豁免 `i2c_add_adapter()` 失败路径（它在 `i2c_del_adapter()` 之前、不受 `memset` 影响），v2 里这条豁免也不再需要——该路径的手动 put 一并删除，统一由 devres 兜底。

## 意义与影响

这条改动把 qcom-CCI 的 of_node 引用计数彻底收口，和前两条合起来刚好凑成 of_node 引用计数的三部曲：

- `02a4a69667a2`：**存指针漏 get**——存 `of_node` 没取引用，循环释放后悬空；
- `56570bdad5e3`（mtd）：**放引用打在已清零指针上**——`memset` 在 `of_node_put` 之前把 `of_node` 清成 `NULL`；
- 本 commit：**同一种 use-after-clear，换了个触发者**——清零不是驱动自己的 `memset`，而是 `i2c_del_adapter()` 内部的 `memset`，驱动里看着「字面正确」的 put 其实是空操作；修法也升级为 devm action。

更普适的教训有两层。**微观**：当被调函数会清零/释放其参数所在的结构时，调用方要么先把自己还需要的字段快照下来再调用它（i2c-mux / mtd / 本系列五 patch 的写法），要么干脆把字段搬出那个结构（本 commit 的 devm 写法）。**宏观**：修复「顺序敏感」类 bug 时，优先选择让正确性**结构性地**成立而非依赖书写顺序的方案——顺序约束会被后续重构悄悄破坏，存储隔离不会。`i2c_del_adapter()` 末尾那次 `memset` 依旧是所有「摘除后还要读 `adap->dev.*`」驱动的地雷，本 commit 只是给 qcom-CCI 拆了雷，雷区本身仍在。

对贡献流程而言，这条 patch 也是「review 建议重构时优先采纳」的样本：v1 功能正确仍被要求推倒重来，v2 拿到两枚 `Reviewed-by` 顺利进树——内核 review 看的不只是「这次对不对」，还有「未来还能不能保持对」。

## 参考

- **引入 `memset` 的 commit** [`bd4bc3dbded9`](https://github.com/torvalds/linux/commit/bd4bc3dbded9)（"i2c: Clear i2c_adapter.dev on adapter removal"，Jean Delvare）：本 bug 的根因所在，它在 `i2c_del_adapter()` 末尾加了对 `adap->dev` 的清零。
- **devm 机制权威文档** [`Documentation/driver-api/driver-model/devres.rst`](https://docs.kernel.org/driver-api/driver-model/devres.html)：devres 托管资源的设计、`devm_add_action_or_reset` 的语义与生命周期保证。
- **v1 方案参照** `drivers/i2c/i2c-mux.c:417`（`i2c_mux_del_adapters`）：i2c 子系统里「先快照 `np`、再 `i2c_del_adapter`、再 `of_node_put(np)`」的成熟写法，v1 即照此、v2 据此升级。
- **同文件 devm 范例** `drivers/i2c/i2c-core-base.c:1860`（`devm_i2c_del_adapter`）：i2c 核心自己就用 `devm_add_action_or_reset` 托管 adapter 删除，v2 的写法在埋雷的同一个文件里有先例。

## 相关阅读

- **从零到合入的完整贡献流程（本案例全过程复盘）** —— [Linux 内核贡献指南](/vibe-reading/articles/OS/Linux/Contributions/linux-kernel-contribution-guide)：以本条 patch 为案例讲解邮件列表提交流程，含 v1→v2 两轮 review 迭代经验（review 建议重构时优先采纳、commit message 按 feedback 精简）。
- **一次性修复 5 个 i2c 总线驱动的 device_node 引用计数泄漏** —— [Linux series-20260815](/vibe-reading/articles/OS/Linux/Contributions/linux-series-20260815-i2c-ofnode-refcount-leak-series)：同根因的 5 驱动系列（兄弟 patch，采用 v1 的 cache-before-del 快照写法）。本篇（qcom-CCI）是更早单独发的 standalone，v2 升级为 devm；该系列把 mpc/cpm/ibm_iic/opal/pnx 五个一起收口，根因同是 `i2c_del_adapter` 的 `memset`（`bd4bc3dbded9`）。
- **为 i2c-pnx 添加 device tree 支持并套用 adap->dev.of_node 的 of_node_get 模式** —— [Linux commit-b41a216](/vibe-reading/articles/OS/Linux/PRs/linux-commit-b41a216-of-i2c-pnx-dt-support)：同一 bug→fix 弧的 i2c-pnx 实例。b41a216（2012）加了 of_node_get 却漏了 put；2026 年由 `05515d1` 用快照写法补齐——根因同是 `i2c_del_adapter` 的 `memset`（`bd4bc3dbded9`）。
- **通用化 OF I2C 支持并确立 adap->dev.of_node 的 of_node_get 模式** —— [Linux commit-9fd049](/vibe-reading/articles/OS/Linux/PRs/linux-commit-9fd049-of-i2c-generalize-of-support)：`adap->dev.of_node = of_node_get()` 模式的源头（2010）。qcom-CCI 一连串 of_node 修复（02a4a6 补 get、本篇修 put 失效）本质上都是把偏离了 9fd049 模式的代码拉回来。
- **为 Qualcomm CCI 驱动补齐 device tree 节点的引用计数** —— [Linux commit-02a4a6](/vibe-reading/articles/OS/Linux/PRs/linux-commit-02a4a6-qcom-cci-of-node-refcount)：本 commit 的前序（被 `Fixes:` 指向）。那篇给 qcom-CCI 补了 `of_node_get` / `of_node_put`，却把 put 放在 `i2c_del_adapter()` 之后，埋下本篇修复的坑；建议先读它再读本篇。
- **修复 del_mtd_device 清零顺序引发的 of_node 引用泄漏** —— [Linux commit-56570b](/vibe-reading/articles/OS/Linux/PRs/linux-commit-56570b-mtd-del-device-of-node-refcount)：同思路的另一条落地线。mtd 是驱动自己的 `memset` 在 `of_node_put` 前清零 `of_node`，本篇是 `i2c_del_adapter()` 内部的 `memset` 干同样的事——两条对照可见「use-after-clear」在不同子系统的共通形态与同一套解法。
- **驱动模型与基础设施** —— [Linux CodeWiki 7.1 · 12-driver-model](/vibe-reading/articles/OS/Linux/CodeWiki/7.1/12-driver-model)：platform driver 的 probe/remove 框架、设备注册/注销模型与 devm 托管资源机制，`cci_probe` / `cci_remove` 与 devres 回调正处其中，可对照理解这些清理步骤的编排。
