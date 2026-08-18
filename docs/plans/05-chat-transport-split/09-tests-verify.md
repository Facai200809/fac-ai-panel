# 步骤 09：测试与验证

> 文件：`src/test/**` 全量更新/新增、`spec/chat.md`、`spec/f-ai-chat.md`、`.agents/pipeline.config.yaml`
> 依赖：步骤 01-08 全部完成

---

## 目标

补齐两段式传输的测试覆盖（防御机制为重点），同步行为契约与 spec_mapping，跑通全量验证命令。

---

## 模块结构

```
src/test/
├── unit/
│   ├── chat-agent.test.ts                  [新增] ChatAgent 传输层单测
│   └── adapt-messages.test.ts              [改造] reasoning 块映射 + artifact 未知块忽略（用户决策 2026-08-18）
├── component/f-ai-chat/
│   ├── use-ag-ui-chat.test.ts              [改造] 新 payload + 防御机制 + 挂载被动 subscriber 用例
│   ├── ag-ui-adapter.test.ts               [改造] messageId 内容项 + 查找/替换原语
│   └── f-ai-chat.test.tsx                  [改造] agent mock 表面切换（ChatAgentSurface）
├── integration/
│   └── chat-service.test.ts                [改造] createAgent → ChatAgent 断言
└── unit/
    └── chat-store.test.ts                  [改造] 草稿 createConversation + registerConversation
spec/chat.md                                [改造] 两段式传输契约
spec/f-ai-chat.md                           [改造] agent 表面 / delta 语义 / 防御机制
```

---

## 测试用例清单

### chat-agent.test.ts（新增，mock global.fetch）

| 场景 | 断言 |
|------|------|
| runAgent 组装 POST body | `threadId` / `messages`（映射 AguiMessage 最小结构：仅 role/content，无 id/name/toolCallId）/ `resume` 透传；header 含 `Authorization: Bearer token` |
| runAgent 先开通道再 POST | 通道未开时先发 GET /chat/stream，**收到订阅就绪 RAW 事件（首帧）后再 POST**（握手时序） |
| 草稿态（threadId=null）惰性建会话 | 先调注入的 createConversation → 通道 URL 用新 id → 回调 onConversationCreated |
| 草稿态 connect() | threadId=null 时 connect() 不发任何 GET 请求（通道守卫） |
| POST 非 2xx | runAgent reject（Error） |
| **POST 超时** | fetch 超时（AbortController abort）→ runAgent reject；**失败后 isRunning 复位 false**（后续 abortRun/发送守卫不误判）；**subscriber 保留**（被动订阅不中断，attach 实时回显可持续） |
| **建会话/开通道失败复位** | createConversation reject / 通道握手超时 → runAgent reject 且 isRunning=false（不残留活跃态） |
| SSE 帧解析 | `data:` 行多行拼接；注释行（`: keepalive`）/空帧忽略；`id:`/`event:` 忽略 |
| **SSE 换行兼容** | `\r\n\r\n` 帧边界与 `\r` 行尾均正确解析（同 `\n\n` 场景） |
| **SSE 非 JSON 帧容错** | data 载荷非 JSON → 忽略该帧不抛错、不打断流，后续合法帧正常分发 |
| 订阅就绪 RAW 事件 | 忽略不分发，但作为通道 ready 信号 resolve（首帧即可，不依赖 JSON 解析成功） |
| **setSubscriber 被动订阅** | 仅 connect() + setSubscriber(sub)（无 runAgent）时，通道事件分发到 sub（attach 实时回显）；setSubscriber(null) 后事件丢弃 |
| 事件分发 | 各类型归一化到 subscriber 对应回调；字段 typeof 守卫收窄 |
| **TOOL_CALL_ARGS 累积** | START 记 name → 多段 ARGS delta 拼接 → END 时 JSON.parse 为完整 toolCallArgs 分发；**END 仅带 toolCallId（无内嵌 name/args）时仍拿到完整 name/args** |
| **TOOL_CALL_ARGS 解析失败兜底** | 拼接结果非 JSON / 空串 → toolCallArgs 兜底 `{}`，不抛错不打断分发 |
| **孤儿 TOOL_CALL_END** | 未收到过 START 的 END（toolCalls 缓冲无该 id）→ 丢弃不分发 |
| **STEP_STARTED / STEP_FINISHED** | 仅分发 stepName（协议无 stepId），不读 raw.stepId |
| **RUN_ERROR 无 runId** | payload 省略 runId（不报错），hook 守卫短路放行 |
| 无 subscriber | 通道事件全部丢弃（不抛错） |
| RUN_FINISHED | isRunning 置 false；terminalReceived 置 true |
| **终态后不重连** | 收到 RUN_FINISHED 后流 EOF → 不发起新 GET（重连仅限 run 进行中） |
| **attach 无 run 进行证据 EOF 不重连** | 仅 connect() + setSubscriber(sub)（无 RUN_STARTED/STARTED 类事件，isRunning=false）后流 EOF → 不发起新 GET（attach 到空闲/已结束会话，防重连死循环；发送时 ensureChannel 重建） |
| **attach 实时回显期间断线重连** | connect() + setSubscriber(sub) 后收到 RUN_STARTED（isRunning=true）→ 流 EOF → 指数退避重开 GET（attach 进行中 run 的断线可恢复） |
| **abortRun 后 EOF 不重连** | abortRun 清空 subscriber 后流 EOF → 不重连；终态事件在无订阅者时仍记录 terminalReceived |
| **终态先于订阅者守卫处理** | 无 subscriber 时收到 RUN_FINISHED/RUN_ERROR → 不抛错且 terminalReceived 置位（isRunning 复位），EOF 后不重连 |
| **死通道重开（closed 判定）** | 通道 EOF 后（closed=true）再次 runAgent → ensureChannel 重开新 GET（不在旧通道上直接 POST） |
| **异常断开重连** | 未到终态时流 EOF → 指数退避重开 GET；disposed 后不再重连 |
| abortRun | POST /chat/stop + 清 subscriber（后续事件丢弃）；返回 ChatStopResponse（accepted/waiting_hint/noop 按 mock 响应） |

### use-ag-ui-chat.test.ts（改造，防御机制重点）

| 场景 | 断言 |
|------|------|
| 正常流 | STARTED 建内容项 → CONTENT 累计 → END 收尾，最终文本 = 各 delta 拼接 |
| **孤儿 delta 丢弃** | 未收到 STARTED 直接 CONTENT → chats 不变（不新增/不更新） |
| **孤儿 END 丢弃** | 未收到 STARTED 直接 END → chats 不变 |
| re-STARTED 幂等 | 同一 messageId 重复 STARTED → 内容项不重复 |
| END 携带 textMessageBuffer | 以 buffer 兜底替换（模拟断线丢失 delta 的补救） |
| runId 守卫 | RUN_FINISHED 的 runId ≠ 活跃 run → 不复位 generating/runState |
| 孤儿 TOOL_CALL_END | 无活跃回合 → 丢弃 |
| TOOL_CALL_END 去重 | 同 toolCallId 重复 → 不重复追加 |
| POST 受理失败 | runAgent reject → onError + 占位消息置 failed + generating=false |
| 挂载 connect + setSubscriber / 卸载 dispose | mount 调 agent.connect() **且 agent.setSubscriber(subscriber)**（被动订阅注册）；unmount 调 agent.dispose() |
| **attach 实时回显** | 仅挂载（未 sendMessage）时注入 RUN_STARTED + TEXT_MESSAGE_STARTED/CONTENT/END → 建占位消息与内容项并展示文本（防御模型生效）；注入孤儿 CONTENT（无 START）→ 静默丢弃；注入 RUN_FINISHED(success) → 触发 onRunFinished（拉历史收敛） |
| **onRunFinished 触发时机** | RUN_FINISHED(success) / RUN_ERROR / stopGenerate（abortRun 返回 accepted/noop）各触发一次；**interrupt（waiting）不触发**；POST 受理失败不触发；**stopGenerate 收到 waiting_hint 不触发**（保持 waiting 态） |
| **syncedMessages 整体替换** | 引用变化 → 非受控模式内部 chats 被整体替换；引用不变（同一 memo）→ 不触发；受控模式不生效 |

> 原有用例（乐观占位 / interrupt / resume / 防重入 / 受控模式）保留，仅更新 mock 表面与事件 payload 形状。

### 其余测试改造

- **ag-ui-adapter.test.ts**：buildTextContentItem/buildReasoningContentItem 带/不带 id 两态；findMessageWithContentItem 命中/未命中；replaceContentItemById 替换/追加；appendToolCallToGroup 去重。
- **f-ai-chat.test.tsx**：agent mock 由 AbstractAgent 换 ChatAgentSurface（含 connect/dispose/setSubscriber）；透传 onRunFinished / syncedMessages 到 hook。
- **chat-service.test.ts**：createAgent 断言 ChatAgent 表面（threadId 可空）；移除 HttpAgent mock。
- **chat-store.test.ts**：createConversation 不再调 service（草稿）；registerConversation 前置 + 高亮 + chatKey 不变 + **messages 引用不变（不重置）**；refreshMessages 拉取写入 + 防竞态守卫（activeConversationId 变化时不写入）。
- **adapt-messages.test.ts**（用户决策 2026-08-18）：`reasoning` 块 → `{ type:'reasoning', content:[{type:'output_text', text}] }`（与运行时通道一致）；reasoning + text + tool_call 混合 batch 排序（reasoning 置顶）；`artifact` 块（未知 type）跳过不崩；无 reasoning 时行为不变（回归）。

---

## 契约同步（facai-contract 语义）

> 📌 **spec/ 契约已在 fa1df5c 预置为两段式**（与计划 05 同期提交）：`spec/chat.md` 已含 `ChatAcceptResponse`/`ChatStopInput`/`ChatStopResponse` 导出标识、两段式接口节、草稿态 store 语义、终态刷新行为；`spec/f-ai-chat.md` 已含 `ChatAgentSurface` 表面、防御式增量模型、`onRunFinished`/`syncedMessages` props。pipeline.config.yaml 的 spec_mapping 已补 `schemas/agent.ts` / `services/chat-agent.ts`。**本步骤不再改写契约，只做一致性校验**：

- 编码实现完成后，运行 selfcheck 的 `contract_sync` 检测，确认 `src/schemas/agent.ts`、`src/services/chat-agent.ts`、`src/components/f-ai-chat/` 等新增文件与 spec 标识符一一对应（无缺漏、无多余）。
- 若编码过程中发现 spec 与实现有出入（如 DTO 字段名、事件 payload 语义），按 facai-contract 流程修订 spec 并回归 selfcheck。
- 确认 `@ag-ui/client` 无残留 import（grep `@ag-ui/client` 应为空）。
- ADR-006 状态已在前序提交（0a488f1）置为 **Accepted**（待确认项按 openapi.yaml 闭环），本步骤无需再翻转状态。

### ⚠️ 本轮用户决策对应的 spec delta（编码阶段须经 facai-contract 同步，不得遗漏）

1. **attach 阶段实时回显（Q1）**：`spec/f-ai-chat.md` §边界条件「刷新发生在 running 态：进行中 run 的增量**不回显**（孤儿事件静默丢弃）」与用户决策（实时回显）**直接冲突**——修订为：attach 阶段 hook 注册被动 subscriber（`agent.setSubscriber`），进行中 run 的后续事件经防御式增量模型**实时回显**（START 建项 / 孤儿 delta 丢弃 / 终态 `onRunFinished` 拉历史收敛）；attach 窗口前已发出且后端不补发的事件不补，以终态拉历史为准。同步在 `spec/chat.md` §关键行为约定 / §边界条件补「attach 实时回显」表述（含 `ChatAgentSurface.setSubscriber` 表面）。`spec/chat.md` §stores `registerConversation` 语义补「**不重置 messages 引用**（避免 syncedMessages 替换清空流式展示）」。
2. **终态历史刷新适配 reasoning ContentBlock（Q2）**：`spec/chat.md` §对外导出 `ContentBlock` 契约标识符补 `ReasoningBlock`（`{ type:'reasoning'; reasoning }`，openapi ContentBlock 变体）；§历史消息加载「ContentBlock → ContentItem 映射」补 `reasoning → { type:'reasoning', content:[{type:'output_text', text}] }`（与运行时通道一致）；`artifact` 变体不映射、列为未覆盖（已知边界）。

---

## 验证命令

```bash
# 1. 安装/更新依赖（@ag-ui/core 提升为直接依赖，@ag-ui/client 移除）
yarn install

# 2. 类型检查
npx tsc -b

# 3. 单测全量
npx vitest run

# 4. 自检（依赖方向 / import 风格 / 契约同步 / 编译）
python .agents/skills/facai-selfcheck/scripts/selfcheck.py
```

验收口径：

- `@ag-ui/client` 从 `package.json` 与 `src/` 全部 import 中消失（grep 确认）
- 孤儿 delta/end 静默丢弃的用例全绿
- 终态后不重连 / attach 实时回显（setSubscriber 被动订阅）/ 草稿 connect 守卫 / 通道就绪握手 / waiting_hint 停止语义的用例全绿
- reasoning 历史映射（type:'reasoning' ContentItem）与 artifact 未知块忽略的用例全绿
- `npx tsc -b` 无类型错误、selfcheck 无 FAIL 项
