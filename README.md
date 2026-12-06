# Tile Relay — 教学显存台（实际出帧工单 + 独立显示复验）

一个纯静态、零运行时依赖的教学模拟器：A/B 两块各 4 个灰格，RAM 初值全零；
CPU 侧两个直接映射槽按「块地址 mod 2」索引且必须同标签才命中；真实写回只统计
**送到 RAM 的数据格**（装槽、预演不计）。

## 运行与测试

```bash
npm test                 # node --test：49 个引擎/封存/工单/屏票测试
node scripts/serve.mjs   # 或 python3 -m http.server 8931，然后浏览器打开
# http://127.0.0.1:8931/index.html
```

页面使用 ES module，必须经 HTTP 提供（不要直接 file:// 双击）。

## 页面地图（保留原普通首页与原实胞画布）

| 页面 | 宽度 | 作用 |
| --- | --- | --- |
| `index.html` | 普通宽页 | 原正常首页：布局挂载（Conflict A=0/B=2；Parallel A=0/B=1）、Paint bench 两种画图（CPU 合成图 / 真 RAM 图）、Old composition PNG / Public RAM PNG 导出、Bus CSV、Save/Open bench 实档存开、原 Independent display 单探；新增**实际出帧工单**面板与**三屏 A 探分开存票**面板 |
| `work.html` | 390px | 出帧工单续做页：打开主页 Save 的普通存档，用真实按钮逐笔做完追加动作；实时 CPU/RAM 画布、槽位、总线账；RAM 真达 A=5/B=7 才出现「可以交屏」；可存完成档与 Bus CSV |
| `screen-clear.html` / `screen-retained.html` / `screen-masked.html` | 390px | 三个独立显示复验屏页：开同一低流量成件 + 首页分开存的 A 探票，真实点「实读 B」，存可复开独立票与接屏 CSV，也可复开/拒收被篡改票 |
| `screen.html` | 普通宽页 | 三屏总页：三张屏卡、多选复开三份独立票、导出合并 `screen-connect.csv` |

## 规定的真实路径（与测试、E2E 一致）

1. **基线**：Conflict 与 Parallel 各 Mount → `Cache A test value 2`（A 格0=2）→
   `Cache B test value 3`（B 格2=3）。导出两张旧 CPU 图、真 RAM 图、`tile-bench.json`、
   `bus-trace.csv`。逻辑 CPU 图两盘相同 `[2,3]`；Conflict 因 B 地址 2 与 A 地址 0 同槽，
   装 B 时把 A 的脏格 `A:0:0:2:eviction` 真送 RAM（RAM 点对 `[2,0]`）；
   Parallel 两地址落不同槽，RAM 点对仍 `[0,0]`。
2. **真首档**：Conflict 只刷 A2（`test-A` 一行）即工单锚点（主页「置真首档 Conflict·A2」
   或手动 Mount + Execute）。默认上限 **4 追加动作 / 8 写数据格** 枚举全 **21** 条可行序列；
   紧单 **2 笔 / 3 格无解**。两个非压过成本点：
   - 最少操作：`direct-A → direct-B` 或 `direct-B → direct-A`（等价先后），两笔各实送整块
     4 格，共 **8 格**；同标签直接写会合上该块真实既有值并失效驻块，异标签直接写不得赶走
     同槽真脏块（由 `test/core.test.mjs` 锁定）。
   - 最少流量：`cached-A(5) → cached-B(7) → fence`，共 **3 笔 2 格**：撞槽只把 A 的新 5
     逐格写回（`A:0:0:5:eviction`），Fence 只送 B 的 7（`B:2:2:7:fence`）。
3. **两流程分流到 390 页**：在主页工单面板对各自首笔点真实按钮（低流量首笔
   `cached-A`；最少操作首笔 `direct-A`）→ Save bench 存普通档 → 打开 `work.html`
   开档 → 用页内真实按钮做完余笔 → RAM 达标后 Save 完成档。上限在中途始终按当前真实
   待写位/内容与已耗格数重算（`src/workorder.mjs` 的 `analyze` 复用 `src/orders.mjs`
   的物理规划器）。
4. **三屏显示复验固定使用同一低流量完成档**（封记示例 `ae504ece…`）：
   - 主页 Open 该完成档后，对 Clear / Retained / Masked 各点「实读 A」并分别存
     `relay-A-<screen>-slip.json`（A 均为公开 RAM 格0=5，地址0 落槽0 的冷读诊断，
     **不分配、不替换**显示端原槽）。
   - 各 `screen-<mode>.html`（390）开生产者档 + 对应 A 票后点「实读 B」：
     Clear → B 从公开 RAM 读 7，判定 **5/7 收**（accepted）；
     Retained → 显示端自己的直映槽0 已驻真 B 地址 2 的老块 `[0,0,3,0]`，B 命中本地
     返回 **3**，即使生产端已 Fence 仍为 3，判定 **5/3 真退**（stale-rejected）；
     Masked → B 为 covered 无像素，判定 **遮挡待**（masked-pending）。
   - 每屏存 `tile-relay-<mode>-screen-ticket.json` 与 `tile-relay-<mode>-connect.csv`；
     `screen.html` 可合并三票导出 `screen-connect.csv`。所有 CSV 行与票都带同一生产者
     封记。

## 封存与防篡改

- 普通档 `pack(state)` = `{version,layout,log,checksum}`，FNV-1a 封记；`reopen` 先验封记，
  再逐行动作**物理重放**并与整档比对——改总线流量、改物理布局、改值（即使重算轻封记）
  都会以 `physical replay` 拒绝（见 `test/core.test.mjs`）。
- 工单 JSON（`workOrderDocument`）内嵌 `generatedFrom` 真档封记、每条序列每步的真实
  traffic / CPU / RAM / 槽快照。
- 屏票/A 票（`src/screen.mjs`）内嵌完整生产者档、显示端地方缓存快照（每槽地址与四格）、
  每条探位（地址/槽/偏移/命中/来源/值）与判定，另有 `documentChecksum`；`verifyDocument`
  同时校验票封记、生产者物理回放、缓存重放、探值重放与判定重算。篡改总线、地方台标/缓存、
  实值或判定均不能作为原档继续（`test/screen.test.mjs` 含重算封记后的伪造用例）。

## 源码结构

- `src/stock.mjs` 布局/地址/格偏移/目标常量；`src/memory.mjs` 槽、装入、逐脏格写回、直接整块提交、Fence。
- `src/journal.mjs` 挂载、合法动作门、`move` 真实记账（每行含 cpu/ram/traffic/slots 快照）、published 判定。
- `src/orders.mjs` 21 序列物理枚举（4/8 默认信封，支持途中已耗重算）。
- `src/workorder.mjs` 序列明细重放、Pareto 非压过成本点与等价先后、工单 JSON/CSV。
- `src/archive.mjs` 封记、pack/reopen、总线 CSV。
- `src/receiver.mjs` 显示端独立直映缓存与非分配诊断探；`src/screen.mjs` 屏会话、A 票/独立票、核验、接屏 CSV。
- `src/view.mjs` 两块四格画布；`src/labels.mjs` 原英文控件文案与中文工单/屏文案。
- 页面脚本：`src/ui.mjs`（首页）、`src/work-page.mjs`、`src/screen-page.mjs`、`src/screen-hub.mjs`。
