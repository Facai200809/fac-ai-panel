# 实现计划：真实后端契约对齐 + JWT 认证体系

## 目标

把数据层从「假设契约」迁移到「真实后端 openapi」（ADR-003），并补齐 JWT 认证闭环（ADR-004）。
当前 schemas + `apis/base.ts` 已对齐，但 apis/services/stores/pages 仍是旧契约，**编译已红**；本计划修复破损层并新建 auth 全链路 + 登录页 + 路由守卫。

**验证命令**：`npx tsc -b && npx vitest run`

## 决策依据

- [ADR-003 真实后端契约对齐](../../decisions/003-real-backend-contract-adaptation.md)
- [ADR-004 JWT 认证](../../decisions/004-user-authentication-jwt.md)
- [spec/chat.md 行为契约](../../spec/chat.md)
- [spec/auth.md 行为契约](../../spec/auth.md)
- 真实后端 openapi：`docs/external/openapi.yaml`

## 现状与范围

### 已完成（不在本计划范围，保持不动）

```
src/schemas/auth.ts          ✅ 新建（User/LoginRequest/LoginResponse + AUTH_TOKEN_KEY/AUTH_USER_KEY，snake_case）
src/schemas/common.ts        ✅ PaginatedResult<T>（ApiResponse 已移除）
src/schemas/chat.ts          ✅ snake_case，Conversation 无 messages，CreateConversationRequest 含必填 title+model
src/apis/base.ts             ✅ localhost:8080 + JWT 请求拦截器 + 401 登出跳转
src/components/f-ai-chat/    ✅ FAiChat 封装组件（ADR-002，消费，不改）
```

### 本计划覆盖（破损重写 / 缺失新建）

```
src/apis/chat.ts             ❌ 破损：引用已删类型 + 旧路径 → 重写（仅流式 URL）+ 拆出 conversation.ts
src/apis/conversation.ts     ❌ 缺失 → 新建（list/create/查单条）
src/apis/auth.ts             ❌ 缺失 → 新建（POST /auth/login）
src/services/chat.ts         ❌ 破损：getMessages / 旧签名 / 无 token → 重写
src/services/auth.ts         ❌ 缺失 → 新建
src/stores/chat.ts           ❌ 破损：messages / loadingMessages / removeConversation → 重写
src/stores/auth.ts           ❌ 缺失 → 新建（token/user/isAuthenticated + login/logout/bootstrap）
src/pages/chat/index.tsx     ❌ 破损：消费 messages / 无 token 注入 → 重写
src/pages/chat/message-adapter.ts  ❌ 删除（ADR-003：无历史消息）
src/pages/login/index.tsx    ❌ 缺失 → 新建（Semi Form）
src/router/RequireAuth.tsx   ❌ 缺失 → 新建（路由守卫）
src/router/routes.tsx        ❌ 改造：包裹 RequireAuth + 加 /login 路由
src/App.tsx                  ❌ 改造：挂载时调 bootstrap()
src/test/**                  ❌ 3 个测试全引用旧契约 → 重写
```

## 架构总览

最终文件结构与职责（全部落在合法依赖方向内）：

```
src/
├── schemas/                         ← 叶子（已完成，本计划不动）
│   ├── auth.ts                        User / LoginRequest / LoginResponse / AUTH_TOKEN_KEY
│   ├── chat.ts                        ChatMessage / Conversation / CreateConversationRequest（snake_case）
│   └── common.ts                      PaginatedResult<T>
├── apis/
│   ├── base.ts                        ✅ axios 实例 + JWT 注入 + 401（已完成）
│   ├── chat.ts                        【重写】仅 chatStreamUrl() 构造 POST /chat URL（不经 axios）
│   ├── conversation.ts                【新建】conversationApi.fetchList/fetchOne/create（经 axios）
│   └── auth.ts                        【新建】authApi.login（POST /auth/login，不带 token）
├── services/
│   ├── chat.ts                        【重写】listConversations/createConversation/getConversation/createAgent(id,token)
│   └── auth.ts                        【新建】authService.login（不写 localStorage、不改 store）
├── stores/
│   ├── chat.ts                        【重写】conversations/activeConversationId/loading + 动作（无 messages）
│   └── auth.ts                        【新建】token/user/isAuthenticated + login/logout/bootstrap（持久化 localStorage）
├── pages/
│   ├── chat/
│   │   ├── index.tsx                  【重写】FAiChat（agent 含 token 注入）+ 历史 List（无 message-adapter）
│   │   └── index.module.less          微调（移除 loadingMessages 分支相关样式，如有）
│   └── login/
│       └── index.tsx                  【新建】Semi Form（用户名+密码）→ useAuthStore.login → 跳回 from
├── router/
│   ├── RequireAuth.tsx                【新建】未登录 → Navigate /login（带 state.from）
│   ├── routes.tsx                     【改造】受保护路由包 RequireAuth；新增 /login 反向守卫
│   └── base.ts                        不变
├── App.tsx                            【改造】挂载调 useAuthStore.bootstrap()
└── test/
    ├── unit/
    │   ├── chat-store.test.ts           【重写】新动作（无 messages/removeConversation）
    │   └── auth-store.test.ts           【新建】login/logout/bootstrap
    └── integration/
        ├── chat-service.test.ts         【重写】新签名 + createAgent(id, token)
        └── auth-service.test.ts         【新建】login 透传
```

依赖方向（全部合法：高层 → 低层，叶子纯净）：

```
schemas/*            ← 叶子，无依赖（已完成）
apis/base.ts         ← schemas/auth（已完成）
apis/chat.ts         ← ./base（仅借 API_BASE_URL）
apis/conversation.ts ← ./base, schemas/chat, schemas/common
apis/auth.ts         ← ./base, schemas/auth
services/chat.ts     ← apis/chat, apis/conversation, schemas/chat, schemas/common, @ag-ui/client
services/auth.ts     ← apis/auth, schemas/auth
stores/chat.ts       ← services/chat, schemas/chat, schemas/common
stores/auth.ts       ← services/auth, schemas/auth
pages/chat/          ← components/f-ai-chat, services/chat, stores/chat, stores/auth, schemas/chat
pages/login/         ← stores/auth, schemas/auth, @douyinfe/semi-ui
router/RequireAuth   ← stores/auth
router/routes.tsx    ← pages/*, router/RequireAuth
App.tsx              ← stores/auth, router/base
```

## 步骤索引

| 步骤 | 文件 | 内容摘要 | 依赖 |
|------|------|----------|------|
| 01 | [01-apis.md](./01-apis.md) | apis 层：重写 `chat.ts`（仅流式 URL）+ 新建 `conversation.ts` + 新建 `auth.ts` | schemas（已完成） |
| 02 | [02-services.md](./02-services.md) | services 层：重写 `chat.ts`（含 `createAgent(id, token)`）+ 新建 `auth.ts` | 01 |
| 03 | [03-stores.md](./03-stores.md) | stores 层：重写 `chat.ts`（去 messages）+ 新建 `auth.ts`（token 持久化 + bootstrap） | 02 |
| 04 | [04-pages.md](./04-pages.md) | pages 层：重写 `chat/index.tsx`（token 注入）+ 删 `message-adapter.ts` + 新建 `login/index.tsx` | 01, 02, 03 |
| 05 | [05-router-and-app.md](./05-router-and-app.md) | 新建 `RequireAuth.tsx` + 改造 `routes.tsx`（守卫 + /login）+ 改造 `App.tsx`（bootstrap） | 03, 04 |
| 06 | [06-tests-verify.md](./06-tests-verify.md) | 重写 3 个旧测试 + 新建 auth 测试 + `tsc` / `vitest` 验收 | 01–05 |

## 依赖关系图

```
        ┌─────────────────────┐
        │ 01 apis 层          │ ← 修复编译红，全链路基础
        │  chat / conv / auth │
        └──────────┬──────────┘
                   ▼
        ┌─────────────────────┐
        │ 02 services 层      │
        │  chat / auth        │
        └──────────┬──────────┘
                   ▼
        ┌─────────────────────┐
        │ 03 stores 层        │
        │  chat / auth        │
        └──────────┬──────────┘
                   ▼
        ┌─────────────────────┐
        │ 04 pages 层         │ ← 汇聚点：chat 重写 + login
        │  chat / login       │
        └──────────┬──────────┘
                   ▼
        ┌─────────────────────┐
        │ 05 router + App     │ ← 守卫接线 + bootstrap
        └──────────┬──────────┘
                   ▼
        ┌─────────────────────┐
        │ 06 tests + 验收     │
        └─────────────────────┘
```

> 步骤 01→05 为严格线性依赖（每层只依赖下层）；06 依赖全部。无可并行步骤（数据层逐层叠加 + auth/chat 共线推进）。

## 关键设计决策（贯穿全链路）

1. **schemas + apis/base 已就位，本计划从 apis 业务接口起步**：叶子层与拦截器不动，避免重复劳动；修复编译红只需重写 apis/chat.ts 并补齐 conversation.ts。
2. **流式不经 axios**：`POST /chat` 走 `HttpAgent`（fetch + SSE）；`apis/chat.ts` 只提供 `chatStreamUrl()`，`services/chat.ts` 用它 + token 构造 `HttpAgent`。token 由 pages 从 auth-store 取注入 `createAgent(id, token)`。
3. **services 不读 store（保持可单测）**：token 由调用方（pages）显式注入 services；持久化与状态归 store。
4. **store 去掉历史消息与删除**：后端本批无 messages / DELETE 接口；`useChatStore` 只持有 `conversations` / `activeConversationId` / `loadingConversations`；切换会话即从空白对话开始，后端 agent run 时按 threadId 重建上下文。
5. **auth-store 是登录态单一真相源**：`bootstrap()` 同步从 localStorage 恢复（避免刷新闪烁）；`login()` 写 localStorage + state；`logout()` 清 localStorage + state。`apis/base.ts` 的 401 拦截器只清 localStorage + `window.location`，不依赖 store（避免循环依赖）。
6. **RequireAuth 声明式守卫**：受保护路由外包一层；未登录带 `state.from`，登录后 `navigate(from ?? '/')` 回原页。

## 约定（继承自 coding-rule.md / domain-extra-rule.md）

- **依赖方向**：严格按白名单；schemas 纯叶子禁止 import 任何上层（含 Semi-UI）。
- **import 风格**：跨模块用 `@/`；同模块内用 `./`；纯类型用 `import type`。
- **错误处理**：services 用 `throw new Error` 上抛；axios 层统一拦截规范化；禁止 `as any` / `as unknown as` / `@ts-ignore`。
- **命名**：类型 `PascalCase`；函数/变量 `camelCase`；常量 `UPPER_SNAKE_CASE`；领域 DTO 字段对齐后端 `snake_case`（函数/变量仍 camelCase）；文件/目录 `kebab-case`。
- **Semi-UI 优先**：登录页用 Semi `Form`；样式用设计 token（`var(--semi-color-*)`）。
- **测试归口**：测试放 `src/test/`，业务源码不散落测试。
- **注释语言**：中文。

## 版本基线

- `@ag-ui/client@0.0.57`（`HttpAgent` / `AbstractAgent`）
- `@douyinfe/semi-ui@^2.102.0`（`Form` / `List` / `Toast` / `AIChatDialogue` / `AIChatInput`）
- `axios@^1.19.0` / `zustand@^5.0.14` / `react-router-dom@^6`
