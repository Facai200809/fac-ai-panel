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
│   └── chat-agent.test.ts                  [新增] ChatAgent 传输层单测
├── component/f-ai-chat/
│   ├── use-ag-ui-chat.test.ts              [改造] 新 payload + 防御机制用例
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
| runAgent 组装 POST body | `threadId` / `messages` / `resume` 透传；header 含 `Authorization: Bearer token` |
| runAgent 先开通道再 POST | 通道未开时先发 GET /chat/stream，POST 在其后 |
| 草稿挂载 connect 为 no-op | threadId=null 时 connect() 不发任何 GET（零网络请求）；runAgent 的 ensureThreadId 后才开通道 |
| 草稿态（threadId=null）惰性建会话 | 先调注入的 createConversation → 通道 URL 用新 id → 回调 onConversationCreated |
| POST 非 2xx | runAgent reject（Error） |
| SSE 帧解析 | `data:` 行多行拼接；注释行（`: keepalive`）/空帧忽略；`id:`/`event:` 忽略 |
| 订阅就绪 RAW 事件 | 忽略不分发 |
| 事件分发 | 各类型归一化到 subscriber 对应回调；字段 typeof 守卫收窄 |
| 无 subscriber | 通道事件全部丢弃（不抛错） |
| RUN_FINISHED | isRunning 置 false |
| abortRun | POST /chat/stop + 清 subscriber（后续事件丢弃） |
| 通道异常重连 | 指数退避后重开 GET；disposed 后不再重连 |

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
| 挂载 connect / 卸载 dispose | mount 调 agent.connect()；unmount 调 agent.dispose() |
| **onRunFinished 触发时机** | RUN_FINISHED(success) / RUN_ERROR / stopGenerate 各触发一次；**interrupt（waiting）不触发**；POST 受理失败不触发 |
| **syncedMessages 整体替换** | 引用变化 → 非受控模式内部 chats 被整体替换；引用不变（同一 memo）→ 不触发；受控模式不生效 |

> 原有用例（乐观占位 / interrupt / resume / 防重入 / 受控模式）保留，仅更新 mock 表面与事件 payload 形状。

### 其余测试改造

- **ag-ui-adapter.test.ts**：buildTextContentItem/buildReasoningContentItem 带/不带 id 两态；findMessageWithContentItem 命中/未命中；replaceContentItemById 替换/追加；appendToolCallToGroup 去重。
- **f-ai-chat.test.tsx**：agent mock 由 AbstractAgent 换 ChatAgentSurface（含 connect/dispose）；透传 onRunFinished / syncedMessages 到 hook。
- **chat-service.test.ts**：createAgent 断言 ChatAgent 表面（threadId 可空）；移除 HttpAgent mock。
- **chat-store.test.ts**：createConversation 不再调 service（草稿）；registerConversation 前置 + 高亮 + chatKey 不变；refreshMessages 拉取写入 + 防竞态守卫（activeConversationId 变化时不写入）。

---

## 契约同步（facai-contract 语义）

- **spec/chat.md**：接口节改写为两段式（`POST /chat` 受理 JSON、`GET /chat/stream?conversation_id` SSE、`POST /chat/stop`）；services 节 `createAgent` 签名更新（threadId 可空 + onConversationCreated + 惰性建会话 + 草稿 connect no-op）；stores 节 `createConversation` 草稿语义 + `registerConversation` + `refreshMessages`；补 `ChatAcceptResponse` / `ChatStopInput` / `ChatStopResponse` 导出标识；关键行为补「run 终态（success/error/cancelled）后拉取一次历史刷新」（补充决策 4）。
- **spec/f-ai-chat.md**：agent 表面改 `ChatAgentSurface`（来自 schemas/agent）；事件适配节改为防御式增量模型（CONTENT 给 delta、按 messageId 查找、孤儿事件静默丢弃、runId 守卫）；补 `onRunFinished` / `syncedMessages` props 与终态刷新行为；断线重连行为入边界条件；版本基线头部清除 `@ag-ui/core`（类型自建，ADR-006 §2 修订）。
- **pipeline.config.yaml**：spec_mapping 补充（步骤 01 已列）；确认 `@ag-ui/client` 与 `@ag-ui/core` 无残留 import。
- **ADR-006 修订（走 facai-decision）**：① 决策 2 改为「**类型自建**」——函数式 `RunAgentParameters` 等自建于 `schemas/agent.ts`，移除 `@ag-ui/core` 类型依赖（原「保留 @ag-ui/core 为类型来源」删除）；② 状态 Proposed → Accepted，追加修订记录（断线不补发 + 静默丢弃、决策 3 草稿 connect no-op / 通道惰性打开、决策 4 终态拉历史）。

---

## 验证命令

```bash
# 1. 更新依赖（@ag-ui/client 与 @ag-ui/core 移除）
yarn install

# 2. 类型检查
npx tsc -b

# 3. 单测全量
npx vitest run

# 4. 自检（依赖方向 / import 风格 / 契约同步 / 编译）
python .agents/skills/facai-selfcheck/scripts/selfcheck.py
```

验收口径：

- `@ag-ui/client` 与 `@ag-ui/core` 从 `package.json` 与 `src/` 全部 import 中消失（grep 确认）
- 孤儿 delta/end 静默丢弃的用例全绿
- `npx tsc -b` 无类型错误、selfcheck 无 FAIL 项
