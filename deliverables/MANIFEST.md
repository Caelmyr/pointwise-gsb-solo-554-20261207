# Deliverables — 真实按钮工单与显示复验存档

本目录是对任务规定完整操作路径的**真实执行证据**：所有 JSON / CSV / PNG 都由
Chromium + Playwright 驱动仓库自带页面、点击真实按钮（Mount / Execute / 实读 A /
实读 B / Save bench / Open bench / 存票 / 复开票）在桌面宽页与 390px 新页上生成，
不是在应用里预填的日志。可用仓库自带模块随时重放核验：

```bash
npm test                       # 49 个引擎/工单/屏票单元测试
node deliverables/verify-chain.mjs   # 重放本目录全部封记、物理账、探值与防篡改
```

最近一次执行：72 项浏览器断言全部通过、`verify-chain.mjs` 全部 PASS。

## 目录与封记链

生产者低流量成件封记（`flows/low/low-done-tile-bench.json` 的 `checksum`）：
`ae504ece…`（FNV-1a，由 `src/archive.mjs` 计算；每次确定性重放一致）。
所有 A 票、三屏独立票、接屏 CSV 的每一行都带同一封记。

- `baseline/conflict/`、`baseline/parallel/`
  - `tile-bench.json`：两布局各实际缓存刷 A2（格0=2）、B3（格2=3）后的原账（含每行
    CPU/RAM 点对、traffic、每槽快照与封记）。
  - `old-composition.png` / `public-frame.png`：页面两个 canvas 的真实导出（320×179 PNG）。
  - `bus-trace.csv`：总线 CSV。Conflict 末行 `1,test-B,2,3,2,0,1,A:0:0:2:eviction`
    （撞槽把真实 A2 送 RAM）；Parallel 末行 writes=0、RAM 点对 `[0,0]`。
- `flows/low/`
  - `low-step1-after-main-cached-A.json`：主页工单面板对最少流量方案真做首笔
    `cached-A(5)`（同标签合并脏位、0 总线）后 Save 的**普通存档**——即带到 390 页的交接档。
  - `low-done-tile-bench.json`：`work.html`（390）开该档后逐笔真实执行
    `cached-B(7)`（撞槽 eviction 送 `A:0:0:5`）与 `fence`（送 `B:2:2:7`）完成档；
    全链实送 **2 个数据格 / 4 行账**，RAM 为 A=`[5,0,0,0]`、B=`[0,0,7,0]`。
  - `bus-trace.csv`：`test-A → cached-A → cached-B → fence` 完整时序。
- `flows/fast/`
  - `fast-step1-after-main-direct-A.json`：主页真做首笔 `direct-A`（实送整块 4 格、
    合上既有值 `[2,0,0,0]`→`[5,0,0,0]` 并失效槽0）后的普通存档。
  - `fast-done-tile-bench.json`：390 页续做 `direct-B`（实送 B 整块 4 格
    `[0,0,7,0]`）完成档；两笔直接共实送 **8 格 / 3 行账**，RAM 与低流量成件逐字节相同。
  - `bus-trace.csv`：两行 direct 的四格写流。
- `display/slips/relay-A-<screen>-slip.json`：在普通首页 Open 低流量完成档后，对
  Clear / Retained / Masked 各真实点「实读 A」并**分开存出**的 A 探票（含完整生产者档、
  显示端初始地方缓存、A 探位与值 5、票封记）。
- `display/tickets/tile-relay-<screen>-screen-ticket.json`：各自 `screen-<mode>.html`
  （390）开生产者档 + 对应 A 票、真实点「实读 B」后存出的可复开独立票：
  - clear：B=`7` source=`RAM read` → verdict `accepted`（5/7 收）；
  - retained：显示端直映槽0 驻真 B 地址 2 的老块 `[0,0,3,0]`，B=`3` source=`local hit`
    → verdict `stale-rejected`（5/3 真退；A 冷读为非分配诊断，未替换原槽）；
  - masked：B source=`covered`、value=null → verdict `masked-pending`（遮挡待）。
  票内 `cache` 快照、`probes`（地址/槽/偏移/命中/来源/值）与 `documentChecksum`
  均可由 `src/screen.mjs` 的 `verifyDocument` 重放。
- `display/csv/`：每屏 `tile-relay-<mode>-connect.csv`（表头 + A/B 两行，带封记）、
  主页 `screen-connect-A.csv`（三屏 A 探）、总页合并 `screen-connect-all-six-probes.csv`
  （三屏 × A/B 共 6 行，同一封记）。
- `display/tampered/tampered-<screen>.json`：把独立票票封记改坏的样本；页面复开与
  `verify-chain.mjs` 均拒绝（更深入的「重算封记后改总线/缓存/判定」伪造由
  `test/screen.test.mjs` 覆盖）。
- `screenshots/`：关键真实页面截图（桌面工单全列、首页三屏 A 面板、390 工单完成页、
  三个 390 屏页、三屏总页、Conflict 基线首页）。截图环境缺少 CJK 字体，中文在图中显示为
  方框，但 DOM 文本与本目录 JSON/CSV 中的中文字段均为真实字符串并经断言核验。

## 复现实验路径（与任务工单一致）

1. `npm run serve`，开 `http://127.0.0.1:8931/index.html`。
2. 两布局分别 Mount → 选 `Cache A test value 2` Execute → 选 `Cache B test value 3`
   Execute → 导出两张 PNG / Save bench / Bus CSV（证据见 `baseline/`）。
3. Conflict 下 Mount + `Cache A test value 2`（或点工单面板「置真首档 Conflict·A2」）
   → 工单面板列出 21 序列、Pareto 两点 `[2,8]×2 等价先后` 与 `[3,2]`、紧单 2/3 无解。
4. 低流量：点 Front 卡 `cached-A` 的「本页真做首笔」→ Save bench → 开 `work.html`
   （视口 390）→ Open 该档 → 执行 `cached-B` 与 `Fence` → Save 完成档。
5. 最少操作：首页重置真首档 → 点 `direct-A` 首笔 → Save → `work.html` 开档 →
   执行 `direct-B` → Save（证据见 `flows/fast/`）。
6. 首页 Open 低流量完成档 → 三屏各「实读 A」→「存 A 分开票」。
7. 分别开 `screen-clear.html` / `screen-retained.html` / `screen-masked.html`
   （390）→ Open 低流量完成档与对应 A 票 → 「实读 B」→ 存独立票与接屏 CSV；
   或在 `screen.html` 多选三票复开并导出合并 CSV。
