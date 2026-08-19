# 006-chat-transport-split

- 状态：Accepted
- 日期：2026-08-14
- 关联：取代 [ADR-003](./003-real-backend-contract-adaptation.md) 决策#8（流式端点形态）；影响 [ADR-002](./002-semi-agui-chat-wrapper.md) §3（agent 类型来源）、[ADR-005](./005-ask-user-interrupt-resume.md) 传输描述（resume 语义不变，仅承载通道变化）

## 背景与问题

现行流式方案是「单 POST 即流」：`POST /chat`（body = `RunAgentInput`）升级为 SSE，事件直接在**该响应体**里回流。该形态由 `@ag-ui/client` 的 `HttpAgent` 原生承载，存在硬伤：

1. **发送与接收绑死在同一连接**：页面刷新 / 断网 / 切后台后 fetch 终结，agent run 虽可能仍在后端执行，前端却再无通道接回流——`HttpAgent` 无重连、无 `Last-Event-ID`、SSE 解析丢弃 `id:` 游标（`@ag-ui/client` 0.0.57 实测，npm 稳定版至今未落地原生 resume）。
2. **后端已定案拆分**（不随前端意愿）：`POST /chat` 只负责发送（不再升级 SSE）；事件流改由独立的 `GET /chat/stream` SSE 通道承载。`HttpAgent` 的模型（一次 POST、响应体即事件流、一个 run 一个 fetch、RUN_FINISHED 即 complete）与「长驻共享 GET 通道 + POST 仅触发 run」根本错位。
3. **事件层已被项目自建**：`FAiChat` 的 `use-ag-ui-chat.ts` + `ag-ui-adapter.ts` 自己实现了 ag-ui 事件 → Semi 消息状态机，并未使用 `@ag-ui/client` 的 apply/状态聚合层；项目对 `@ag-ui/client` 的**运行时依赖仅剩 `HttpAgent` 一个类**（services 构造点），其余全部是 type-only import。

待决策：两段式接口的前端承接形态，以及 `@ag-ui/client` 的去留。

## 决策

### 1. 接口形态：GET 建 SSE 通道，POST 只发送（后端定案，前端对齐）

- **`GET /chat/stream?conversation_id=xxx`**：SSE 事件流通道，事件词汇表沿用 ag-ui。
  - `conversation_id` **必填**（不支持空值隐式建会话）：通道永远 attach 到一个已存在的会话。
  - **调用时机**：① 切换历史聊天窗口时（attach 到该会话的事件流，含进行中 run）；② 新会话**首次发消息**时（先经 `/conversation/create` 建会话拿到 id，再打开通道，见下）。
  - **点「新建会话」按钮不触发任何后端调用**（仅本地草稿态），会话真正创建推迟到首条消息。
- **新会话首条消息的三步串联**（时序固定）：`POST /conversation/create`（title/model 由前端补默认，ADR-003 #7 契约不变）→ 拿到 `conversation_id` 后打开 `GET /chat/stream` 通道 → `POST /chat` 发送消息。
- **`POST /chat`**：请求参数与现行 `RunAgentInput` **完全一致**（含 run/resume 两种模式，见 ADR-005），响应为普通 JSON（不再 SSE 升级）；前端只把它当「受理/失败」信号，事件一律走 GET 通道。

### 2. 事件词汇表沿用 ag-ui，类型自建（不依赖 `@ag-ui/core`）

- SSE `data:` 载荷仍为 ag-ui 标准事件（`TEXT_MESSAGE_*` / `REASONING_*` / `TOOL_CALL_*` / `STEP_*` / `RUN_*` / `STATE_*` / interrupts）。
- **类型自建**（修订：原「保留 `@ag-ui/core` 为类型来源」删除）：`AgentMessage` / `RunAgentParameters`（函数式）/ `AgentInterrupt` / 事件 payload 统一自建于 `schemas/agent.ts`，结构对齐后端 `RunAgentInput` 契约、历史消息 `ContentBlock` 结构、ADR-005 interrupt 结构；`@ag-ui/core` 与 `@ag-ui/client` 一并彻底移除（无任何 import 残留）。

### 3. 移除 `@ag-ui/client` 运行时依赖，自建 ChatAgent 承载两段式通道

- `services` 不再构造 `HttpAgent`；自建轻量 `ChatAgent`（fetch + SSE 解析 + 事件分发），**对外保持 FAiChat 已消费的 agent 表面**（`runAgent` / `abortRun` / `isRunning` / `messages` / `addMessage` / `setMessages` + per-event subscriber 回调），使 `FAiChat` 内部状态机改动收敛。
- `runAgent` 语义改为：POST `/chat` 发送（body 同现行）；事件消费来自组件生命周期内已打开（或随首个 run 打开）的 GET 通道，直到终态事件。
- 通道生命周期归组件内 agent 层管理（切会话经 `key` 重挂载即重建通道），pages 不直连 SSE；断线重连 / 刷新后重开通道由该层负责。
- **草稿态（threadId=null）惰性开通道**（修订补充）：`connect()` 在草稿态为 **no-op**，不发起无效 GET（避免以 `conversation_id=null` 打请求导致后端 parse 失败）；通道在首个 `runAgent` 的 `ensureThreadId`（惰性建会话回填）之后才真正打开。
- 从 `package.json` 移除 `@ag-ui/client`。

### 4. run 终态后拉取历史刷新（补充决策 2026-08-18）

- **触发时机**：每次 run 进入**终态**后，拉取一次该会话历史。终态 = `RUN_FINISHED`（success）、`RUN_ERROR`、前端主动停止（cancelled）；`waiting`（ask_user 中断）是**暂停不是结束**，不触发（resume 后的终态再刷新）。POST 受理失败（run 未开始）不触发。
- **动作**：经既有 `GET /message/list?conversation_id=xxx` 拉取最新 `MessageRecord[]`，适配后**整体替换**对话区展示——补齐断线期间丢失的 delta、工具结果、产物等后端已落库内容，使展示与后端权威一致。
- **归属**：刷新编排归 pages/store（store 新增 `refreshMessages`；pages 经 `onRunFinished` 回调接线）；`FAiChat` 新增 `syncedMessages` 同步通道（非受控模式整体替换内部 chats），组件不直连 service。
- **动机**：两段式下流式展示是瞬态，且决策 3 补充「断线不补发」会导致残缺文本；run 结束后后端已落库，拉一次即收敛到权威状态，代价是一次分页请求。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
|------|------|------|----------|
| **A. 自建 ChatAgent，移除 `@ag-ui/client` 运行时，`@ag-ui/core` 类型彻底自建（schemas/agent，结构对齐后端契约）** | 与两段式模型天然契合；重连/恢复自主可控；运行时与类型依赖面均最小（现状本就 type-only + 一个类）；顺带消除 client apply 层「buffer 滞后一个 delta」怪癖 | 需自写 SSE 解析 + 事件分发（约百行，边界清晰）+ 自建类型需结构对齐 | ✅ |
| B. 保留 `@ag-ui/client`，custom fetch 把共享 GET 通道桥接成 per-run Response | 表面不动 | 与库模型对抗：需自建通道管理器再包装成 HttpAgent 期望的形状，间接层零收益；重连仍要自己写；delta 滞后怪癖保留；绑死一个不适合的传输层 | ❌ |
| C. 自定事件 schema（自创词汇，不沿用 ag-ui 事件名） | 依赖最少 | 丢 ag-ui 事件词汇表，与后端 / `MessageRecord` / interrupt 的类型对齐脱节，纯自虐 | ❌ |
| D. 维持现状（单 POST SSE） | 零改动 | 后端已定案拆分，不可行 | ❌ |

## 理由

1. **「能适配」不等于「值得适配」**：`HttpAgent` 经 custom fetch 桥接技术上塞得进两段式，但那意味着先把共享通道管理好、再反向伪装成「一个 run 一个 Response」喂给库——所有重活仍要自己做，库只提供一层用不上的生命周期包装。适配是为了复用价值，不是为了留依赖。
2. **项目早已自建事件层**：`FAiChat` 的状态机、adapter、渲染全部自研，`@ag-ui/client` 在本项目的实际贡献只有 `HttpAgent` 这一个类 + 一组类型；干掉它代价极小、收益直接（重连恢复自主权）。
3. **刷新断流是本次改造的核心动因**：SSE 通道与 POST 解耦后，刷新 = 重开 GET 通道 attach 同一会话，进行中 run 的事件可续接——这正是 `HttpAgent` 永远给不了的能力（官方 resume 至今未进稳定版）。
4. **类型与运行时分离最划算**：ag-ui 的价值在事件词汇表（与后端、历史消息、interrupt 结构对齐），不在那个 50 行的传输实现；留 `@ag-ui/core` 类型、换自研传输，是价值/成本比最高的切法。
5. **「新建会话」本地化符合直觉**：点新建按钮不打后端，避免产生一堆空会话；真实创建推迟到首条消息（后端经空 `conversation_id` 隐式建），列表刷新时机后移到 run 终态/首条消息后。

## 正面后果

- 刷新 / 断网后重开通道即可续接进行中 run，流式不再「一刷新就死」。
- 发送（POST）与接收（GET）解耦，POST 失败与流断开是两个独立、可分别处理的故障域。
- 移除 `@ag-ui/client` 运行时依赖，SSE 解析 / 重连 / 事件分发全部自主可控、可单测。
- 点「新建会话」按钮零后端调用，不再产生空会话记录；会话创建复用既有 `/conversation/create` 契约，无新增后端语义。
- run 终态后拉历史整体替换展示（补充决策 4）：断线丢失的 delta、工具结果、产物等后端落库内容自动收敛，流式展示与后端权威一致。

## 负面后果与缓解

- **自建 SSE 解析与通道管理**：→ 缓解：范围收敛在 agent 层一个模块（解析 SSE `data:` 行 + JSON.parse + 按事件类型分发），边界清晰可单测；`FAiChat` 状态机经保持 agent 表面不动。
- **事件 buffer 累积从 client apply 层移入 adapter，hook 增量语义变化**（现状 `TEXT_MESSAGE_CONTENT` 回调收到的是不含当前 delta 的 buffer）：→ 缓解：自建分发按事件原始语义直接给 `delta`，由 adapter 自行累积，语义更直；同步调整 `use-ag-ui-chat.ts` 与其测试。
- **`services/chat.ts` 构造点与集成测试需改造**（`HttpAgent` 移除）：→ 缓解：改动集中在 `createAgent` 与 `integration/chat-service.test.ts`，属一次性迁移。
- **「新建会话」流程变化影响 store 契约**（`createConversation` 在 chat 主流程不再被调用，列表刷新时机后移）：→ 缓解：store 增加本地草稿态；`/conversation/create` 是否保留由后端确认（见待确认项）。
- **终态拉历史多一次请求 + 整体替换展示**：→ 缓解：替换发生在终态（流式已停，无增量冲突），一次分页请求代价可接受；`waiting` 不触发避免 ask_user 卡片闪动；替换仅在 `syncedMessages` 引用变化时生效（页面 memo 稳定）。

## 待确认（依赖后端，实现计划前需闭环）

1. GET 通道**断线重连的补发语义**：是否支持 `Last-Event-ID` 或游标重放错过的增量（决定前端重连层的形态）。
2. `POST /chat` 普通 JSON 响应体结构（受理确认 / run_id / 错误码）。

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-08-14 | 初次建档：后端定案两段式传输（GET SSE 通道 + POST 仅发送），事件词汇表沿用 ag-ui；决策移除 `@ag-ui/client` 运行时依赖、保留 `@ag-ui/core` 类型，自建 ChatAgent 承载（Proposed，待评审） |
| 2026-08-18 | 补充决策：断线重连后端不补发任何消息，前端防御机制——收到 delta/end 而之前未收到对应 start 时静默丢弃（start 建消息 / delta/end 按 id 查 messages，有则更新、无则丢弃）；新增决策 4：run 终态（success / error / cancelled）后拉取一次历史整体替换展示（waiting 不触发） |
| 2026-08-19 | 决策 2 修订：`@ag-ui/core` 类型依赖**彻底移除**，`RunAgentParameters` 等自建于 `schemas/agent.ts`（结构仍对齐后端契约与 ag-ui 词汇表）；决策 3 补充：草稿态（threadId=null）`connect()` no-op、通道惰性打开；状态 Proposed → Accepted |
