# 实现计划：chat 页面全链路（数据层 + 页面接线）

## 目标

依据 ADR-001，把 chat 页面从「3-FCard 骨架」落地为「会话列表 + `FAiChat` 流式对话」的完整功能页：
补齐 `schemas → apis → services → stores → pages` 全链路，页面采用已实现的 `FAiChat` 封装组件（ADR-002）承载对话与流式，历史区用 Semi `List` 渲染会话切换。

**验证命令**：`npx tsc -b && npx vitest run`

## 决策依据

- [ADR-001 chat 页面 AI 组件](../../decisions/001-chat-page-ai-components.md)
- [ADR-002 Semi×ag-ui 封装组件](../../decisions/002-semi-agui-chat-wrapper.md)（`FAiChat` 已实现，本计划消费）
- [spec/chat.md 行为契约](../../spec/chat.md)
- [spec/f-ai-chat.md 封装组件契约](../../spec/f-ai-chat.md)

## 现状与范围

**已实现（不在本计划范围）**：

```
src/components/f-ai-chat/   ← FAiChat 封装组件（ADR-002，已完成）
src/components/f-card/      ← 通用卡片组件（已完成）
src/router/routes.tsx       ← chat 路由已注册
```

**本计划覆盖（当前为空骨架/待接线）**：

```
src/schemas/common.ts       ← 空
src/schemas/chat.ts         ← 空
src/apis/base.ts            ← 仅一行注释
src/apis/chat.ts            ← 仅一行注释
src/services/chat.ts        ← 空
src/stores/chat.ts          ← 空
src/pages/chat/index.tsx    ← 3-FCard 骨架，未接 FAiChat
```

## 架构总览

最终文件结构与职责（数据层 + 页面层，均落在合法依赖方向内）：

```
src/
├── schemas/
│   ├── common.ts              ← 通用响应包装 ApiResponse<T>（叶子，无逻辑）
│   └── chat.ts                ← chat 领域类型：角色/状态/消息/会话/请求响应 DTO
├── apis/
│   ├── base.ts                ← axios 实例：baseURL + 请求/响应拦截器 + 错误规范化
│   └── chat.ts                ← chatApi：路径常量 + 会话/消息 CRUD + 流式端点 URL 构造
├── services/
│   └── chat.ts                ← chatService：业务编排 + createAgent() 构造 HttpAgent
├── stores/
│   └── chat.ts                ← useChatStore：会话列表/当前会话/持久化历史/loading + 动作
├── pages/chat/
│   ├── index.tsx              ← 页面：FAiChat（左）+ 历史 List（右），agent 注入 + 消息适配
│   ├── message-adapter.ts     ← 纯函数：domain ChatMessage[] → FAiChat initialMessages（Semi Message[]）
│   └── index.module.less      ← 网格布局调整（左跨全高放 FAiChat，右跨全高放历史）
└── test/
    ├── unit/
    │   ├── chat-message-adapter.test.ts   ← 消息适配纯函数测试
    │   └── chat-store.test.ts             ← store 动作测试（mock service）
    └── integration/
        └── chat-service.test.ts           ← service 编排测试（mock apis）
```

依赖方向（全部合法：高层 → 低层，叶子纯净）：

```
schemas/common.ts  ←  叶子，无依赖
schemas/chat.ts    ←  叶子，无依赖
apis/base.ts       ←  schemas（隐式，经 axios）
apis/chat.ts       ←  schemas/chat, schemas/common, ./base
services/chat.ts   ←  apis/chat, schemas/chat, @ag-ui/client（HttpAgent）
stores/chat.ts     ←  services/chat, schemas/chat
pages/chat/        ←  components/f-ai-chat, services/chat, stores/chat, schemas/chat, @douyinfe/semi-ui
```

## 步骤索引

| 步骤 | 文件 | 内容摘要 | 依赖 |
|------|------|----------|------|
| 01 | [01-schemas.md](./01-schemas.md) | `schemas/common.ts` + `schemas/chat.ts`：领域类型 / DTO（叶子，无逻辑） | 无 |
| 02 | [02-apis.md](./02-apis.md) | `apis/base.ts` axios 封装 + `apis/chat.ts` 路径声明与 CRUD | 01 |
| 03 | [03-services.md](./03-services.md) | `services/chat.ts`：业务编排 + `createAgent()` 构造 `HttpAgent` | 01, 02 |
| 04 | [04-stores.md](./04-stores.md) | `stores/chat.ts`：Zustand 会话列表 / 当前会话 / 持久化历史 / 动作 | 03 |
| 05 | [05-pages.md](./05-pages.md) | `pages/chat/`：FAiChat 接线 + 历史 List + 消息适配 + 布局调整 | 01, 03, 04 |
| 06 | [06-tests-verify.md](./06-tests-verify.md) | 单测 / 集成测试 + `tsc` / `vitest` 验收 | 01–05 |

## 依赖关系图

```
    ┌──────────────┐
    │ 01 schemas   │ ← 叶子类型，全链路基础
    └──────┬───────┘
           ▼
    ┌──────────────┐
    │ 02 apis      │ ← axios 实例 + 接口路径
    └──────┬───────┘
           ▼
    ┌──────────────┐
    │ 03 services  │ ← 业务编排 + HttpAgent 构造
    └──────┬───────┘
           ▼
    ┌──────────────┐
    │ 04 stores    │ ← Zustand 状态
    └──────┬───────┘
           ▼
    ┌──────────────┐
    │ 05 pages     │ ← 汇聚点：FAiChat + 历史 + 适配
    └──────┬───────┘
           ▼
    ┌──────────────┐
    │ 06 tests     │ ← 验收
    └──────────────┘
```

> 步骤 01→05 为严格线性依赖（每层只依赖下层）；06 依赖全部。无可并行步骤（数据层逐层叠加）。

## 关键设计决策（贯穿全链路）

1. **流式不经 axios**：发送（生成）走 `HttpAgent`（fetch + SSE），直接消费 `POST /chat/conversations/:id/messages` 的 ag-ui 事件流。axios 只负责会话/消息类 RESTful CRUD。`chatApi` 提供流式端点 URL 构造器，`chatService.createAgent()` 用它构造 `HttpAgent`。
2. **store 不持流式状态**：`useChatStore` 只持有会话列表 / 当前会话 / 持久化历史；运行中逐字副本与 `generating` 归 `FAiChat` 组件（ADR-002）。
3. **会话切换重挂载**：`<FAiChat key={activeConversationId} />`，切换会话即重建组件 + 新 agent + 新 `initialMessages`，避免受控模式复杂度。
4. **消息适配归 pages**：domain `ChatMessage` → Semi `Message` 的转换只在 `pages/chat/message-adapter.ts`，schemas 不耦合 Semi 类型。

## 约定（继承自 coding-rule.md / domain-extra-rule.md）

- **依赖方向**：严格按白名单；schemas 纯叶子禁止 import 任何上层（含 Semi-UI）。
- **import 风格**：跨模块用 `@/`；同模块内用 `./`；纯类型用 `import type`。
- **模块可见面**：apis / services / stores 各自经 `index.ts`（或文件本身）统一导出对外 API。
- **错误处理**：services 用 `throw new Error` 上抛；axios 层统一拦截规范化；禁止 `as any` / `as unknown as` / `@ts-ignore`。
- **命名**：类型 `PascalCase`；函数/变量 `camelCase`；常量 `UPPER_SNAKE_CASE`；文件/目录 `kebab-case`。
- **Semi-UI 优先**：历史区用 Semi `List`；组件 API 细节用 Semi MCP 核实。
- **样式**：用 Semi 设计 token（`var(--semi-color-*)`），禁止散落硬编码 hex。
- **测试归口**：测试放 `src/test/`，业务源码不散落测试。
- **注释语言**：中文。

## 版本基线

- `@ag-ui/client@0.0.57`（`HttpAgent` / `AbstractAgent`）
- `@douyinfe/semi-ui@^2.102.0`（`AIChatDialogue` / `AIChatInput` / `List` / `Empty`）
- `axios@^1.19.0` / `zustand@^5.0.14`
