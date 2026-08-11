# 步骤 04：pages 层（重写 chat + 删 message-adapter + 新建 login）

> 文件：`src/pages/chat/index.tsx`（重写）、`src/pages/chat/message-adapter.ts`（**删除**）、`src/pages/chat/index.module.less`（微调）、`src/pages/login/index.tsx`（新建）
> 依赖：[步骤 01](./01-apis.md)、[步骤 02](./02-services.md)、[步骤 03](./03-stores.md)

---

## 目标

- 重写 `pages/chat/index.tsx`：移除 `messages` / `loadingMessages` / `adaptMessages` 消费；`createAgent` 注入从 auth-store 取的 token；历史 List 用 `updated_at`(snake_case) 渲染；移除「删除」入口。
- 删除 `pages/chat/message-adapter.ts`（后端本批无历史消息）。
- 新建 `pages/login/index.tsx`：Semi `Form`（用户名 + 密码），提交调 `useAuthStore.login()`，成功后 `navigate(from ?? '/')`。

---

## 模块结构

```
src/pages/
├── chat/
│   ├── index.tsx              ← 【重写】FAiChat（agent 含 token）+ 历史 List（无删除 / 无 messages）
│   ├── index.module.less      ← 微调（如有 loadingMessages 专属样式可清理）
│   └── message-adapter.ts     ← 【删除】
└── login/
    └── index.tsx              ← 【新建】Semi Form 登录页
```

---

## 核心定义

### 1. `src/pages/chat/index.tsx`（重写）

```tsx
// chat 页面：FAiChat 流式对话（左）+ 会话历史 List（右）。
// pages 负责：从 auth-store 取 token → 经 service 构造含鉴权的 AbstractAgent → 注入 FAiChat；
//            历史区用 Semi List 渲染会话切换。决策依据：ADR-003、ADR-004 §7、spec/chat.md。
import React, { useEffect, useMemo } from 'react';
import { List, Empty, Spin, Typography } from '@douyinfe/semi-ui';
import styles from './index.module.less';
import FCard from '@/components/f-card';
import FAiChat from '@/components/f-ai-chat';
import { chatService } from '@/services/chat';
import { useChatStore } from '@/stores/chat';
import { useAuthStore } from '@/stores/auth';
import type { Conversation } from '@/schemas/chat';

const ChatPage: React.FC = () => {
  // ── chat store（不含 messages / loadingMessages）──
  const {
    conversations,
    activeConversationId,
    loadingConversations,
    loadConversations,
    selectConversation,
    createConversation,
  } = useChatStore();

  // ── auth store（取 token 注入 agent）──
  const token = useAuthStore((s) => s.token);

  // 挂载加载会话列表
  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  // agent 随会话切换重建（含鉴权 token；token 缺失时不构造，守卫保证进入页面前已登录）
  const agent = useMemo(
    () =>
      activeConversationId && token
        ? chatService.createAgent(activeConversationId, token)
        : null,
    [activeConversationId, token],
  );

  return (
    <div className={styles.container}>
      {/* 左：对话 + 输入（FAiChat 一体承载，跨全高） */}
      <FCard className={styles.chatArea}>
        {agent ? (
          // key 随会话切换 → 重挂载组件 + 新 agent（每次切换从空白对话开始）
          <FAiChat
            key={activeConversationId}
            agent={agent}
            placeholder="输入消息，Enter 发送"
          />
        ) : (
          <div className={styles.center}>
            <Empty description="选择或新建会话开始对话" />
          </div>
        )}
      </FCard>

      {/* 右：会话历史（跨全高） */}
      <FCard className={styles.history} title="对话历史">
        {loadingConversations ? (
          <div className={styles.center}><Spin /></div>
        ) : (
          <List<Conversation>
            dataSource={conversations}
            renderItem={(item) => (
              <List.Item
                className={item.id === activeConversationId ? styles.activeItem : undefined}
                onClick={() => selectConversation(item.id)}
                main={
                  <div>
                    <Typography.Text strong>{item.title}</Typography.Text>
                    <br />
                    <Typography.Text type="tertiary" size="small">
                      {/* 后端 updated_at 是 int64 时间戳（ms），snake_case 字段 */}
                      {new Date(item.updated_at).toLocaleString()}
                    </Typography.Text>
                  </div>
                }
              />
            )}
            header={
              <a onClick={() => void createConversation()}>+ 新建会话</a>
            }
            emptyContent={<Empty description="暂无会话" />}
          />
        )}
      </FCard>
    </div>
  );
};

export default ChatPage;
```

> **已移除**：`messages` / `loadingMessages` / `adaptMessages` / `initialMessages` / `onRunStateChange`(调 stopGeneration) / 历史 List 的「删除」extra。
> **`selectConversation` 现在同步**：直接调 store action（不再 `void` + async）。
> **`item.updatedAt` → `item.updated_at`**：对齐后端 snake_case（`updated_at` 是 int64 ms 时间戳，`new Date(ms)` 直接构造）。

### 2. `src/pages/chat/message-adapter.ts` —— **删除**

后端本批 `/conversation/{id}` 不含 messages 字段，无历史消息可适配；`FAiChat` 的 `initialMessages` 不传（默认无），每次会话切换从空白对话开始。后续后端补 `GET /conversation/{id}/messages` 时再恢复该文件 + `initialMessages` 路径。

### 3. `src/pages/chat/index.module.less`（微调）

若有 `.center` 仅为 `loadingMessages` 服务，保留（`loadingConversations` 也用到）；否则不动。检查并清理任何引用已删字段的死样式。

### 4. `src/pages/login/index.tsx`（新建）

```tsx
// 登录页：Semi Form（用户名 + 密码）→ useAuthStore.login → 跳回来源页。
// 已登录访问 /login 时反向守卫跳回 /（由路由表处理，见步骤 05）。
// 决策依据：ADR-004 §6、spec/auth.md。
import React, { useState } from 'react';
import { Form, Button, Toast, Typography } from '@douyinfe/semi-ui';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '@/stores/auth';
import type { LoginRequest } from '@/schemas/auth';
import styles from './index.module.less'; // 若新建样式；首版可不引入样式文件，居中用 inline

interface FromState {
  from?: string;
}

const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const login = useAuthStore((s) => s.login);
  const [submitting, setSubmitting] = useState(false);

  const from = (location.state as FromState | null)?.from ?? '/';

  const handleSubmit = async (values: LoginRequest) => {
    setSubmitting(true);
    try {
      await login(values);
      navigate(from, { replace: true });
    } catch (err) {
      Toast.error({
        content: err instanceof Error ? err.message : '登录失败',
        duration: 3,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.container} style={{
      display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh',
    }}>
      <div style={{ width: 320 }}>
        <Typography.Title heading={3} style={{ textAlign: 'center', marginBottom: 24 }}>
          登录
        </Typography.Title>
        <Form<LoginRequest> onSubmit={(v) => void handleSubmit(v)} labelPosition="inset">
          <Form.Input
            field="username"
            label="用户名"
            rules={[{ required: true, message: '请输入用户名' }]}
            showClear
          />
          <Form.Input
            field="password"
            label="密码"
            mode="password"
            rules={[{ required: true, message: '请输入密码' }]}
          />
          <div style={{ textAlign: 'center', marginTop: 16 }}>
            <Button htmlType="submit" theme="solid" loading={submitting} block>
              登录
            </Button>
          </div>
        </Form>
      </div>
    </div>
  );
};

export default LoginPage;
```

> **可选**：新建 `src/pages/login/index.module.less` 放置 `.container` 居中样式（若偏好样式分离）；首版用 inline style 也可，后续 review 时再抽 less。**注意**：`login()` 失败由 axios 拦截器规范化为 `Error` 上抛，这里 catch 后用 Semi `Toast` 提示——登录请求的 401 是「凭证错误」，不会触发 `apis/base.ts` 的「登出跳转」循环（拦截器已判 `/login` 路径不跳转）。

---

## 调用关系

```
stores/chat.ts (useChatStore)         ← 步骤 03
stores/auth.ts (useAuthStore)         ← 步骤 03
services/chat.ts (chatService)        ← 步骤 02
components/f-ai-chat (FAiChat)        ← 已完成
        │
        ├──► pages/chat/index.tsx
        │      ├─ useChatStore → conversations / activeConversationId / loadConversations / ...
        │      ├─ useAuthStore(s => s.token) → 取 token
        │      ├─ chatService.createAgent(activeConversationId, token) → AbstractAgent
        │      └─ <FAiChat key={activeConversationId} agent={agent} />
        │            └─ 内部 runAgent → fetch POST /chat（agent.headers 已带 Authorization）
        │
        └──► pages/login/index.tsx
               ├─ useAuthStore(s => s.login)
               ├─ <Form onSubmit> → login({username, password})
               │     └─ authService.login → authApi.login → POST /auth/login
               │           └─ 成功：写 localStorage + set isAuthenticated
               └─ navigate(from ?? '/')（from 来自 RequireAuth 写的 location.state）
```

数据流（token 注入链路，核心）：

```
bootstrap() / login() 
   └─► useAuthStore.token
         ▲
         │ pages/chat/index.tsx 订阅
         │
   useAuthStore(s => s.token) 
         │
         ▼
   chatService.createAgent(activeConversationId, token)
         └─► new HttpAgent({ url, threadId, headers: { Authorization: Bearer <token> } })
               └─► FAiChat runAgent → POST /chat（带鉴权）→ SSE
```

---

## 设计要点

1. **token 经 `useAuthStore(s => s.token)` 选择性订阅**：用 selector 只订阅 token 字段，token 变化时组件重渲染重建 agent；不订阅整个 store 避免无关字段（如 user）变化触发重渲染。token 缺失时不构造 agent（`activeConversationId && token` 守卫），但 RequireAuth 保证进入页面前已登录，此守卫主要服务类型安全。
2. **移除 `onRunStateChange` + `stopGeneration`**：后端本批无 stop 端点；停止生成由 FAiChat 内部 `agent.abortRun()` 完成（fetch 中断 + 复位 generating + 占位消息置 cancelled）。page 不再需要观测 run state 调后端。
3. **`item.updated_at` 时间戳处理**：后端 `Conversation.updated_at` / `created_at` 是 `integer int64`（毫秒时间戳），`new Date(item.updated_at)` 直接构造；旧代码的 `updatedAt`（camelCase）已不存在。`selectConversation` 改为同步调用，List.Item 的 onClick 直接 `() => selectConversation(item.id)`。
4. **删除 `message-adapter.ts` 是显式留白**：ADR-003 §6 / spec/chat.md「未覆盖」明确：后端补 messages 接口时再恢复。强行 mock 历史会误导，每次切换从空白对话开始是诚实的体验，连续对话上下文靠后端 agent run 按 threadId 重建。
5. **登录页用 Semi `Form` + `Toast`**：遵循 Semi-UI 优先红线。`Form<Input>` 的 `mode="password"` 自动掩码（spec/auth.md「不明文展示密码」）。登录中 `loading={submitting}` 禁用按钮（spec/auth.md「登录中禁用提交」）。`from` 从 `location.state` 取（RequireAuth 写入），默认 `/`。
6. **登录失败不触发登出循环**：`apis/base.ts` 401 拦截器已判 `!window.location.pathname.startsWith('/login')`，登录页本身的 401（凭证错误）只 reject Error，不跳转；page 层 catch 后用 Toast 提示，符合 spec/auth.md 边界条件「登录请求本身 401」。
7. **登录页样式可选 less**：首版 inline style 居中可运行；若新建 `index.module.less`，遵循 kebab-case 选择器 + Semi 设计 token（不硬编码 hex）。是否新建 less 文件由编码阶段决定，非本计划强制。
