# 步骤 7：测试补齐 + 契约同步 + 自检

> 文件：`src/test/**`、`spec/chat.md`、`spec/f-ai-chat.md`
> 依赖：[步骤 2](./02-transport-args-normalize.md)、[步骤 4](./04-hook-args-fallback.md)、[步骤 5](./05-renderer-tool-detail.md)、[步骤 6](./06-adapt-artifact-merge.md)

---

## 目标

为本次四项改动补齐测试，并把两条通道的行为契约写回 `spec/`，最后跑通自检。

---

## 模块结构

```
src/test/
├── unit/
│   ├── adapt-messages.test.ts          # 改：artifact 聚合口径（含跨 batch 重置）
│   └── chat-agent.test.ts              # 改：args 归一化 + TOOL_CALL_ARGS 转发
└── component/f-ai-chat/
    ├── use-ag-ui-chat.test.ts          # 改：args 兜底与清理
    ├── ag-ui-adapter.test.ts           # 改：resolveToolCallArgs 优先级
    └── tool-call-renderer.test.tsx     # 新：详情展示与空态

spec/
├── chat.md          # 改：历史消息适配段落（去 tool_call_group / reasoning count / paths）
└── f-ai-chat.md     # 改：工具项 args 归一化 + 展示口径
```

---

## 必备用例清单

| 用例 | 位置 | 断言要点 |
|------|------|----------|
| 同 batch 多个 artifact 合并为一项 | `unit/adapt-messages.test.ts` | `content` 里 `type==='artifact'` 的项只有一个，`artifacts.length` = 块数 |
| 同 path 重复出现只更新 size | 同上 | 不新增条目，`size` 取最新 |
| 跨 batch 的 artifact 不合并 | 同上 | 两个 batch → 各一项（覆盖 `flushBatch` 重置点） |
| `tool_result` 跨 batch 回填不回归 | `unit/adapt-messages-cross-batch.test.ts` | 既有用例全绿（不改夹具，仅验证） |
| `toolCallArgs` 为对象 | `unit/chat-agent.test.ts` | 原样透传 |
| `toolCallArgs` 为 JSON 字符串 | 同上 | 解析为对象后透传（本次修复的核心） |
| `toolCallArgs` 为非法字符串 / 数组 / null | 同上 | 退化为 `{}`，不抛错 |
| `TOOL_CALL_ARGS` 帧转发 | 同上 | `onToolCallArgsEvent` 收到 `{ toolCallId, delta }` |
| END 带 args 时忽略 delta | `component/f-ai-chat/use-ag-ui-chat.test.ts` | 工具项 `args` = END 值 |
| END 不带 args 时用 delta 兜底 | 同上 | 工具项 `args` = 解析后值 |
| delta 残缺时退化 `{}` | 同上 | 不抛错、工具项仍存在 |
| 终态清理缓冲 | 同上 | 下一 run 不受上一 run 残留影响 |
| `resolveToolCallArgs` 优先级 | `component/f-ai-chat/ag-ui-adapter.test.ts` | END 非空 > delta > `{}` |
| 详情折叠展示 args 与 result | `component/f-ai-chat/tool-call-renderer.test.tsx` | 默认收起；展开后能看到入参 JSON 与结果原文 |
| 无 args 无 result 不渲染详情 | 同上 | 不出现「调用详情」 |
| 流式中（无 result）不显示结果 | 同上 | 只有入参，且状态为 loading |

---

## 契约同步要点（`spec/`）

- **`spec/chat.md` 历史消息适配段落**：删除 `tool_call_group` / reasoning「聚合为一条并标注 `count`」/ `{ type:'artifact', paths }` 三处与代码漂移的描述，改写为现状：
  - 工具：`tool_use` + 同 id `tool_result` 聚合为**单一** `tool_call` 项（`args` 来自 `input`，`result` / `is_error` 来自配对 result），跨 batch 匹配；
  - reasoning：每轮独立一项，**不聚合、不标注 count**；
  - artifact：每 batch 聚合为**一项** `{ type:'artifact', artifacts:[{ path, suffix?, size }] }`；
  - 顺序：保留后端块原序（**并注明与流式通道的排序口径不一致属已登记的遗留问题**）。
- **`spec/f-ai-chat.md`**：补「`TOOL_CALL_END` 的 `toolCallArgs` MUST 做形态归一化（对象 / JSON 字符串 / 非法→`{}`）」与「`TOOL_CALL_ARGS` 仅作 END 未带 args 时的兜底来源」；补「工具项 MUST 展示聚合后的 `args` 与 `result`」。

---

## 设计要点

1. **不为「不合规」的现状写测试**：`spec/chat.md:142` 要求历史通道排序，而代码不排序——这是**已登记的遗留不一致**（ADR-016），本步骤**不**为任一口径固化测试，改在契约里标注待统一，避免用测试把临时状态钉死。
2. **跨 batch 重置是最易漏的用例**：单 batch 夹具下「漏重置」与「正确实现」行为完全相同，因此必须显式构造两个 batch 的夹具。
3. **归一化用例覆盖「非法输入不抛错」**：这是本次修复的行为底线（修复前也是静默降级），必须有用例锁住，防止后人改成 `throw`。
4. **组件测试按用户视角断言**：`tool-call-renderer` 用例查可见文本（工具名 / 入参字段 / 结果片段），不断言内部 state 或 DOM 结构（`test-rule.md` §3）。
5. **测试全部归口 `src/test/`**：禁止在 `components/` / `services/` / `pages/` 下放置 `*.test.*`（红线）。

---

## 验收

```bash
npx tsc -b                       # 类型零错误
npx vitest run                   # 全量测试通过
/Users/worker/.workbuddy/binaries/python/envs/default/bin/python \
  .workbuddy/skills/facai-selfcheck/scripts/selfcheck.py --fast
```

自检关注项（按既有已知误报核对，勿盲改）：

- `services/chat-agent.ts` / `src/pages/chat/` / `src/components/f-ai-chat/` 改动会触发 `spec/` **契约同步 WARN** —— 本步骤已同步，应在自检后确认 WARN 收敛；
- `adapt-messages.ts` 的**测试覆盖度 WARN 为已知误报**（脚本按字符串匹配 `pages::chat::adapt-messages`，而测试用 `@/` 别名导入），如仍报可加 `// selfcheck:ignore-coverage`；
- 若 `index.tsx` 的 `item as unknown as ToolCallMessage` 仍在，属既有违规（已提交版本无此写法），本次不改但需知悉。
