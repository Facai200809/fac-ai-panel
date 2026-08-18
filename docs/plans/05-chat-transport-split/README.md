# 05-chat-transport-split 实现计划

> 依据 [ADR-006（chat 传输拆分与 @ag-ui/client 移除）](../../decisions/006-chat-transport-split.md)（状态 **Accepted**，待确认项已按 docs/external/openapi.yaml 闭环）：
> - `POST /chat` 纯触发 → `ChatAcceptResponse`（conversationId/jobId/status 恒 accepted/jobType run|resume）
> - `GET /chat/stream?conversation_id=xxx` SSE 通道（conversation_id 必填；建立订阅后先推送订阅就绪 RAW 事件，随后透传 AG-UI 事件；收到 RUN_FINISHED / RUN_ERROR 后关闭；断线重订**不补发**）
> - `POST /chat/stop`（body=threadId）→ `ChatStopResponse.status` 取 accepted / waiting_hint / noop，幂等恒 200
>
> 补充决策（用户 2026-08-18）：断线重连后端**不补发**任何消息，前端加防御机制——收到 delta/end 时若之前未收到过对应 start，**直接静默丢弃**。查找粒度经确认采用**内容项级**（保持「一次助手回合 = 一条助手消息 + content 聚合」的现有展示结构）。

## 目标

把 chat 流式传输从「单 POST 即流（HttpAgent）」迁移为「GET 建 SSE 通道 + POST 仅发送」两段式：自建轻量 ChatAgent（fetch + SSE 解析 + 事件分发 + 通道重连），移除 `@ag-ui/client` 运行时依赖（保留 `@ag-ui/core` 类型），FAiChat 内部状态机改为按 `messageId` 查找的防御式增量模型，并落地「新建会话草稿态」（首条消息才建会话）。**每次 run 终态后（success / error / cancelled）拉取一次历史整体替换展示**（补充决策 4），使展示与后端权威一致。

验证命令：

```bash
npx tsc -b && npx vitest run && python .agents/skills/facai-selfcheck/scripts/selfcheck.py
```

## 架构总览

最终文件结构（新增 + 改造）：

```
src/
├── schemas/
│   ├── agent.ts                           [新增] agent 表面 + subscriber 事件 payload 结构类型（纯类型，零依赖）
│   └── chat.ts                            [改造] 新增 ChatAcceptResponse / ChatStopInput / ChatStopResponse DTO（字段字面量收窄）
├── apis/
│   └── chat.ts                            [改造] URL 构造：POST /chat、GET /chat/stream?conversation_id、POST /chat/stop
├── services/
│   ├── chat-agent.ts                      [新增] ChatAgent：fetch + SSE 解析 + 事件分发 + 通道重连 + POST run/stop + 惰性建会话
│   └── chat.ts                            [改造] createAgent 返回 ChatAgent（threadId 可空）；移除 HttpAgent
├── components/f-ai-chat/
│   ├── types.ts                           [改造] agent: ChatAgentSurface；transformInput/runParameters 迁移到 schemas/agent
│   ├── ag-ui-adapter.ts                   [改造] 文本/思考内容项携带 messageId + 按 id 查找/替换辅助
│   ├── use-ag-ui-chat.ts                  [改造] 防御机制核心：STARTED 建内容项 / delta 累计 / 按 messageId 查找，找不到静默丢弃；终态触发 onRunFinished；syncedMessages 整体替换
│   └── index.tsx                          [改造] 仅类型透传，无渲染结构变化
├── pages/chat/
│   └── index.tsx                          [改造] chatKey 机制（草稿→创建不重挂载）+ onConversationCreated 回调 + onRunFinished 拉历史接线
├── stores/
│   └── chat.ts                            [改造] createConversation 改草稿态；新增 registerConversation / refreshMessages
└── test/
    ├── unit/
    │   └── chat-agent.test.ts             [新增] SSE 解析 / 分发 / 重连 / POST 组装 / 惰性建会话 / 终态不重连 / 草稿守卫
    ├── component/f-ai-chat/
    │   ├── use-ag-ui-chat.test.ts         [改造] 新 payload + 防御机制用例（孤儿 delta 丢弃 / runId 守卫 / waiting_hint 停止语义）
    │   ├── ag-ui-adapter.test.ts          [改造] messageId 内容项 + 查找/替换辅助
    │   └── f-ai-chat.test.tsx             [改造] agent mock 表面切换
    ├── integration/
    │   └── chat-service.test.ts           [改造] createAgent 断言 ChatAgent
    └── unit/
        └── chat-store.test.ts             [改造] 草稿 createConversation + registerConversation
```

## 步骤索引

| 步骤 | 文件 | 内容摘要 | 依赖 |
|------|------|----------|------|
| 01 | [01-schemas-and-deps.md](./01-schemas-and-deps.md) | schemas/agent.ts（agent 表面 + subscriber payload，ChatAgentSurface 增 **setSubscriber（attach 实时回显）**、abortRun 返回 ChatStopResponse）；schemas/chat.ts 增受理/停止 DTO + **ReasoningBlock（openapi ContentBlock 变体）**（字段字面量收窄）；package.json 增 @ag-ui/core 移除 @ag-ui/client；pipeline.config.yaml spec_mapping 补充 | 无 |
| 02 | [02-apis.md](./02-apis.md) | apis/chat.ts 端点 URL 构造（run / stream / stop / health） | 01 |
| 03 | [03-chat-agent-transport.md](./03-chat-agent-transport.md) | services/chat-agent.ts：SSE 解析、事件分发、**TOOL_CALL_ARGS 工具参数 delta 累积（END 时 JSON.parse）**、通道管理与重连（**终态后不重连 / attach 无 run 进行证据不重连 / 死通道 closed 判定**）、**通道就绪握手（订阅就绪 RAW 事件）**、POST run/stop、**messages 映射 AguiMessage 最小结构**、鉴权、**草稿态通道守卫**、**setSubscriber 被动订阅（attach 实时回显）** | 01、02 |
| 04 | [04-chat-agent-service.md](./04-chat-agent-service.md) | services/chat.ts createAgent 改造（threadId 可空 + onConversationCreated + 注入 createConversation）；集成测试迁移 | 03 |
| 05 | [05-adapter-message-id.md](./05-adapter-message-id.md) | ag-ui-adapter.ts：文本/思考内容项携带 messageId；findMessageWithContentItem / replaceContentItemById；工具调用按 toolCallId 去重 | 01 |
| 06 | [06-hook-state-machine.md](./06-hook-state-machine.md) | use-ag-ui-chat.ts：STARTED 建内容项、delta 按 messageId 累计、END 收尾，找不到**静默丢弃**；runId 守卫（**以事件 runId 为准**）；终态触发 onRunFinished；**stopGenerate 消费 ChatStopResponse（waiting_hint 保持 waiting）**；syncedMessages 整体替换；POST 失败置 failed；**挂载注册被动 subscriber（attach 实时回显）** | 01、03、05 |
| 07 | [07-component-types.md](./07-component-types.md) | types.ts / index.tsx 表面对齐（agent/transformInput/runParameters 迁移 + onRunFinished/syncedMessages props），渲染结构不变 | 01、06 |
| 08 | [08-page-store-draft.md](./08-page-store-draft.md) | store 草稿态 + registerConversation + refreshMessages；pages chatKey 机制 + onConversationCreated + onRunFinished 拉历史；**adapt-messages.ts 映射 reasoning → type:'reasoning' ContentItem（与运行时通道一致）** | 04、07 |
| 09 | [09-tests-verify.md](./09-tests-verify.md) | 测试更新/新增（防御机制 + 实时回显 + 终态不重连 + 握手时序 + waiting_hint + **reasoning 历史映射**重点覆盖）；**spec 契约已预置（fa1df5c），本步做一致性校验 + 按用户决策补两处 spec delta（见 09 契约同步）**；全量自检 | 01-08 |

## 依赖关系图

```
       01 (schemas + deps)
      /        \
     ▼          ▼
   02 (apis)    05 (adapter，仅依赖 01，可并行)
     \           /
      ▼         ▼
   03 (chat-agent 传输) ─► 04 (createAgent 接入)
      \                  /
       ▼                ▼
   06 (hook 状态机·防御机制核心) ◄── 05
      │
      ▼
   07 (types/index)
      │
      ▼
   08 (pages/store 草稿) ◄── 04
      │
      ▼
   09 (tests/verify) ◄── 01-08
```

- **可并行**：02 与 05 均只依赖 01；03 依赖 02、05 依赖 01，二者无交叉可并行
- **06 是核心汇聚点**：防御机制（孤儿 delta/end 静默丢弃）在此落地，依赖 03（新 subscriber payload）+ 05（messageId 内容项）
- **08 汇聚点**：依赖 04（agent 可空 threadId + 回调）与 07（组件表面）

## 约定

继承 `coding-rule.md` 与 `domain-extra-rule.md`：

- 依赖方向：schemas（叶子）零依赖；services → apis/schemas；components → schemas（禁 services/stores/pages）；数据由 pages 注入
- import：跨模块 `@/`，同模块 `./`；类型用 `import type`
- 命名：PascalCase 类型 / camelCase 变量 / kebab-case 文件
- 注释中文，说「为什么」；禁止 `as any` / `as unknown as` / `@ts-ignore`
- 传输层（ChatAgent）不走 axios：鉴权头显式注入、HTTP 错误归一为 `throw new Error`（与 HttpAgent 现状一致，见 ADR-004 §7）
- 事件 payload 以 `schemas/agent.ts` 为唯一事实源；`@ag-ui/core` 类型仅在 services 层做 raw 事件解析对齐，components 不 import ag-ui

## 已知边界（本计划不覆盖）

- **attach 阶段实时回显（用户决策 2026-08-18，取代「attach 不回显」旧表述）**：刷新 / 切回 `running` 态会话时，hook 挂载即经 `agent.setSubscriber()` 注册**被动 subscriber**，进行中 run 的后续事件经防御式增量模型**实时回显**（START 建项 / delta 按 messageId 累计 / 孤儿 delta 静默丢弃），终态（RUN_FINISHED/RUN_ERROR）经 `onRunFinished` 拉历史收敛——完整兑现 ADR-006「刷新后重开通道即可续接进行中 run」承诺。残余缺口：attach 窗口**之前**已发出且后端**不补发**的 START/增量不补（孤儿丢弃），展示以终态拉历史 / 切换会话重拉历史为准；attach 到「无进行中 run」会话时无事件回放，展示以 `selectConversation` 拉取的历史为准
- `GET /chat/health` 仅声明 URL，不做心跳消费（后端可选能力，留待后续）
- 断线期间丢失的 delta 在**流式过程中**无法补齐（后端不重放）：依赖 `TEXT_MESSAGE_END` 若携带 `textMessageBuffer` 则兜底替换；run 终态后的历史拉取（补充决策 4）是最终收敛手段
- 通道就绪握手超时（默认 5s）后的早期事件丢失由终态拉历史兜底；不引入「事件缓冲重放」复杂度
- `runParameters.state`（openapi RunAgentInput 可空字段）前端不消费、不发送（后端当前也不消费，存储到 job.extra）
- **工具参数缺失（已知边界）**：若后端 SSE 使用 `TOOL_CALL_CHUNK`（合并增量变体）而非 `TOOL_CALL_ARGS` 逐段 delta，自建 agent 的累积通道收不到参数片段，`TOOL_CALL_END` 兜底分发空 `{}` 参数——该变体归 default 忽略（步骤 03 设计要点 13）；按 openapi 定案（AG-UI 协议事件透传）与 `@ag-ui/client@0.0.57` 实测以 ARGS 变体为准，联调如遇缺失再补 CHUNK 解析

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-08-14 | 初次成稿：两段式传输（GET SSE 通道 + POST 仅发送）、自建 ChatAgent、移除 @ag-ui/client（与 ADR-006 同源） |
| 2026-08-18 | 按 docs/external/openapi.yaml 定案修订：终态后不重连（通道就绪握手 + terminalReceived）、`POST /chat/stop` 停止语义区分（accepted/waiting_hint/noop）、ChatAcceptResponse/ChatStopInput/ChatStopResponse 字段对齐 openapi、草稿态通道守卫、messages 映射 AguiMessage 最小结构、runId 仅 hint |
| 2026-08-18 | 计划复核：与 openapi.yaml 逐项核对（chat/stream 订阅就绪 RAW 事件与终态关流、chat/stop 幂等语义、chat 受理响应字段、RunAgentInput/AguiMessage/MessageRecord DTO、错误码 401/404/422），与 ADR-006 Accepted 及 spec/ 契约一致，可直接进入编码阶段 |
| 2026-08-18 | 事件 payload 按 `@ag-ui/core@0.0.57` EventSchema 复核修订：**TOOL_CALL_END 仅保证 toolCallId**（name 来自 START、args 来自 TOOL_CALL_ARGS delta 累积后 JSON.parse，agent 层新增 ToolCallAccumulator）；STEP_STARTED/STEP_FINISHED 仅 stepName（无 stepId）；RUN_ERROR runId 可选；*_END 的 *Buffer 字段为 passthrough 可选。同步修订步骤 01/03/06/09 与测试用例 |
| 2026-08-18 | plan 阶段复核（本批次）：补齐三处编码前置缺口——① POST 发送侧 AbortController 超时（对齐 axios 缺省 30s）与失败复位（isRunning/subscriber），对齐 ADR-006 决策 1「发送侧超时与重试」；② SSE 帧解析防御（\r\n/\r\n\r\n 换行兼容、非 JSON 帧单帧容错不打断流、ready 握手以首帧为准不依赖解析成功）；③ 步骤 01 注明 spec_mapping 两条 entry 已在 fa1df5c 预置、只核对不新增。同步扩充步骤 09 chat-agent.test.ts 用例（POST 超时/失败复位/换行兼容/非 JSON 帧容错） |
| 2026-08-18 | review-plan 阶段复核（本批次）：修复通道重连语义缺口——① 终态事件（RUN_FINISHED/RUN_ERROR）先于 subscriber 守卫记录 terminalReceived 并复位 isRunning，避免 attach 阶段/abortRun 后终态被丢弃导致「终态后 EOF 被误判为异常而无限重连」；② 重连条件收紧为「run 进行中且有活跃订阅者」（attach 无订阅者 EOF 不重连，发送路径 ensureChannel 重建）；③ StreamChannel 新增 closed 标志，ensureChannel 据此重开死通道（防止在已关闭通道上直接 POST 事件全丢）；④ abortRun 补 threadId=null 缺省返回 noop。同步扩充步骤 09 用例（attach 不重连 / abort 后不重连 / 死通道重开 / 终态先于守卫）。基线核对：@ag-ui/core@0.0.57 实际 EventSchema（TOOL_CALL_END 仅 toolCallId、RUN_ERROR 无 runId、STEP_* 仅 stepName、*_END Buffer 为 passthrough）与 openapi.yaml（ChatAcceptResponse/ChatStopInput/ChatStopResponse/RunAgentInput/AguiMessage/ChatStreamQuery）逐项吻合 |
| 2026-08-18 | review-plan 复核落地两条用户决策：① **attach 阶段实时回显**（Q1 答复）——hook 挂载即 `agent.setSubscriber()` 注册被动 subscriber，进行中 run 事件经防御式增量模型实时回显（START 建项 / 孤儿 delta 丢弃 / 终态 onRunFinished 拉历史收敛）；同步修订步骤 01（surface 增 setSubscriber）/ 03（重连条件改「subscriber 非空 && isRunning && !terminalReceived」，STARTED 类事件置位 isRunning，防 attach 到已结束会话的重连死循环）/ 06（挂载注册被动 subscriber）与本文件已知边界。② **终态历史刷新补齐 reasoning ContentBlock**（Q2 答复）——schemas/chat.ts 增 ReasoningBlock（openapi ContentBlock 变体）；adapt-messages.ts 映射 reasoning → type:'reasoning' ContentItem（与运行时通道 buildReasoningContentItem 一致）；补单测；artifact 因前端暂无产物渲染 UI 声明为已知边界（adaptMessages 对未知块天然跳过）。同时修复计划 08 registerConversation 重置 messages 导致 syncedMessages 引用变化清空草稿首轮流式展示的缺陷（不再重置，草稿态本就为空） |
