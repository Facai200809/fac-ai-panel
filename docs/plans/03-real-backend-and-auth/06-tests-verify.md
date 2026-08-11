# 步骤 06：测试重写与验收

> 文件：
> - `src/test/unit/chat-store.test.ts`（**重写**）
> - `src/test/unit/chat-message-adapter.test.ts`（**删除**）
> - `src/test/unit/auth-store.test.ts`（**新建**）
> - `src/test/integration/chat-service.test.ts`（**重写**）
> - `src/test/integration/auth-service.test.ts`（**新建**）
>
> 依赖：[步骤 01](./01-apis.md) ~ [步骤 05](./05-router-and-app.md)

---

## 目标

把测试对齐新契约：旧测试引用的 `createdAt` / `messageCount` / `getMessages` / `removeConversation` / `CreateConversationResponse` / `messagesStreamUrl` 全部失效（编译红）；重写后覆盖新签名与新动作，并补齐 auth 领域单测 / 集成测试。最后 `tsc -b` + `vitest run` 全绿验收。

---

## 模块结构

```
src/test/
├── unit/
│   ├── chat-store.test.ts              ← 【重写】新动作（无 messages / removeConversation）
│   ├── chat-message-adapter.test.ts    ← 【删除】（被测文件已删）
│   └── auth-store.test.ts              ← 【新建】login/logout/bootstrap + localStorage
└── integration/
    ├── chat-service.test.ts            ← 【重写】新签名 + createAgent(id, token)
    └── auth-service.test.ts            ← 【新建】login 透传
```

---

## 核心定义

> 以下给出测试的「用例骨架」（describe / it 标题 + 关键断言意图），具体实现遵循 vitest + mock 惯例（沿用旧测试风格：`vi.mock('@/services/...', ...)` / `vi.mock('@/apis/...', ...)` + `beforeEach` 重置 store state）。

### 1. `src/test/unit/chat-store.test.ts`（重写）

```ts
// useChatStore 动作测试：mock chatService，验证会话列表加载 / 切换 / 新建。
// 关键变化：无 messages / loadingMessages；selectConversation 同步；无 removeConversation。
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/services/chat', () => ({
  chatService: {
    listConversations: vi.fn(),   // 返回 PaginatedResult<Conversation>
    getConversation: vi.fn(),
    createConversation: vi.fn(),  // 返回 Conversation
    createAgent: vi.fn(),
  },
  DEFAULT_MODEL: 'gpt-4o-mini',
}));

import { useChatStore } from '@/stores/chat';
import { chatService } from '@/services/chat';
import type { Conversation } from '@/schemas/chat';
import type { PaginatedResult } from '@/schemas/common';

const INITIAL_STATE = {
  conversations: [],
  activeConversationId: null,
  loadingConversations: false,
};

/** 构造符合新 Conversation schema（snake_case，含 model/status/max_turns…）的测试夹具 */
function makeConversation(id: string, title?: string): Conversation {
  return {
    id,
    tenant_id: 't1',
    user_id: 'u1',
    title: title ?? `会话 ${id}`,
    model: 'gpt-4o-mini',
    status: 'idle',
    max_turns: 50,
    max_cost_usd: 1.0,
    total_turns: 0,
    total_cost_usd: 0,
    created_at: 1723334400000,
    updated_at: 1723334400000,
  };
}

function makePage(items: Conversation[]): PaginatedResult<Conversation> {
  return { items, total: items.length, page: 1, per_page: 50, total_pages: 1 };
}

describe('useChatStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.setState(INITIAL_STATE);
  });

  it('loadConversations 应加载首页会话列表并默认选中首个', async () => {
    const convs = [makeConversation('c1'), makeConversation('c2')];
    vi.mocked(chatService.listConversations).mockResolvedValue(makePage(convs));

    await useChatStore.getState().loadConversations();

    const state = useChatStore.getState();
    expect(state.conversations).toEqual(convs);
    expect(state.activeConversationId).toBe('c1');
    expect(state.loadingConversations).toBe(false);
  });

  it('loadConversations 无会话时 activeConversationId=null', async () => {
    vi.mocked(chatService.listConversations).mockResolvedValue(makePage([]));

    await useChatStore.getState().loadConversations();

    expect(useChatStore.getState().activeConversationId).toBeNull();
  });

  it('selectConversation 同步切换 activeConversationId（不加载历史）', () => {
    useChatStore.setState({ activeConversationId: 'c1' });

    useChatStore.getState().selectConversation('c2');

    expect(useChatStore.getState().activeConversationId).toBe('c2');
    // 不调用任何 service（旧实现会调 getMessages）
    expect(chatService.getConversation).not.toHaveBeenCalled();
  });

  it('createConversation 应前置新会话并置为激活', async () => {
    const existing = makeConversation('c1');
    useChatStore.setState({ conversations: [existing] });
    const newConv = makeConversation('c2', '新会话');
    vi.mocked(chatService.createConversation).mockResolvedValue(newConv);

    await useChatStore.getState().createConversation();

    const state = useChatStore.getState();
    expect(state.conversations).toHaveLength(2);
    expect(state.conversations[0]).toEqual(newConv);
    expect(state.activeConversationId).toBe('c2');
  });
});
```

### 2. `src/test/unit/chat-message-adapter.test.ts` —— **删除**

被测文件 `pages/chat/message-adapter.ts` 已删（步骤 04），测试同步删除。

### 3. `src/test/unit/auth-store.test.ts`（新建）

```ts
// useAuthStore 测试：login/logout/bootstrap + localStorage 持久化。
// jsdom 提供 localStorage；每个 it 前清空避免串扰。
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/services/auth', () => ({
  authService: {
    login: vi.fn(),
  },
}));

import { useAuthStore } from '@/stores/auth';
import { authService } from '@/services/auth';
import { AUTH_TOKEN_KEY, AUTH_USER_KEY } from '@/schemas/auth';
import type { LoginResponse } from '@/schemas/auth';

function makeLoginResponse(): LoginResponse {
  return {
    token: 'jwt-token-xyz',
    expires_in: 3600,
    user: {
      id: 'u1',
      tenant_id: 't1',
      username: 'alice',
      role: 'admin',
      status: 'active',
      created_at: 1723334400000,
      updated_at: 1723334400000,
    },
  };
}

describe('useAuthStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useAuthStore.setState({ token: null, user: null, isAuthenticated: false });
  });

  it('login 成功应写 localStorage + 更新 state', async () => {
    const res = makeLoginResponse();
    vi.mocked(authService.login).mockResolvedValue(res);

    await useAuthStore.getState().login({ username: 'alice', password: 'pw' });

    const state = useAuthStore.getState();
    expect(state.token).toBe(res.token);
    expect(state.user).toEqual(res.user);
    expect(state.isAuthenticated).toBe(true);
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBe(res.token);
    expect(JSON.parse(localStorage.getItem(AUTH_USER_KEY) ?? '{}')).toEqual(res.user);
  });

  it('login 失败应 throw 且不写 localStorage / 不改 state', async () => {
    vi.mocked(authService.login).mockRejectedValue(new Error('凭证错误'));

    await expect(
      useChatStoreLogin(),
    ).rejects.toThrow('凭证错误');

    const state = useChatStore.getState();
    // 用辅助函数包裹避免类型噪音，主断言在此
  });

  it('logout 应清 localStorage + 重置 state', async () => {
    // 先登录置态
    vi.mocked(authService.login).mockResolvedValue(makeLoginResponse());
    await useAuthStore.getState().login({ username: 'a', password: 'b' });

    useAuthStore.getState().logout();

    const state = useAuthStore.getState();
    expect(state.token).toBeNull();
    expect(state.user).toBeNull();
    expect(state.isAuthenticated).toBe(false);
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull();
  });

  it('bootstrap 应从 localStorage 同步恢复登录态', async () => {
    // 预置 localStorage
    const res = makeLoginResponse();
    localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));

    useAuthStore.getState().bootstrap();

    const state = useAuthStore.getState();
    expect(state.token).toBe(res.token);
    expect(state.user).toEqual(res.user);
    expect(state.isAuthenticated).toBe(true);
  });

  it('bootstrap localStorage 为空时应保持未登录', () => {
    useAuthStore.getState().bootstrap();
    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(state.token).toBeNull();
  });

  it('bootstrap user JSON 损坏时应清残留并视为未登录', () => {
    localStorage.setItem(AUTH_TOKEN_KEY, 'jwt');
    localStorage.setItem(AUTH_USER_KEY, '{not-json');

    useAuthStore.getState().bootstrap();

    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull();
  });
});

// 辅助：login 失败用例的简化调用（编码阶段内联即可，此处仅为示意）
async function useChatStoreLogin() {
  await useAuthStore.getState().login({ username: 'a', password: 'b' });
}
```

> 注：上述「login 失败」用例的辅助函数仅为示意，编码阶段直接内联 `await expect(useAuthStore.getState().login(...)).rejects.toThrow('凭证错误')`，并紧跟断言 `expect(useAuthStore.getState().isAuthenticated).toBe(false)` + localStorage 未写入。

### 4. `src/test/integration/chat-service.test.ts`（重写）

```ts
// chatService 编排测试：mock apis/chat + apis/conversation，验证业务编排与 HttpAgent 构造（含 token）。
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HttpAgent } from '@ag-ui/client';

vi.mock('@/apis/chat', () => ({
  chatApi: {
    chatStreamUrl: vi.fn(),
  },
}));
vi.mock('@/apis/conversation', () => ({
  conversationApi: {
    fetchList: vi.fn(),
    fetchOne: vi.fn(),
    create: vi.fn(),
  },
}));

import { chatService } from '@/services/chat';
import { chatApi } from '@/apis/chat';
import { conversationApi } from '@/apis/conversation';
import type { Conversation, CreateConversationRequest } from '@/schemas/chat';

function makeConversation(id: string): Conversation {
  return {
    id, tenant_id: 't1', user_id: 'u1', title: `会话${id}`, model: 'gpt-4o-mini',
    status: 'idle', max_turns: 50, max_cost_usd: 1, total_turns: 0, total_cost_usd: 0,
    created_at: 1723334400000, updated_at: 1723334400000,
  };
}

describe('chatService', () => {
  beforeEach(() => vi.clearAllMocks());

  it('listConversations 应透传 conversationApi.fetchList（默认 page=1, per_page=50）', async () => {
    const page = { items: [makeConversation('c1')], total: 1, page: 1, per_page: 50, total_pages: 1 };
    vi.mocked(conversationApi.fetchList).mockResolvedValue(page);

    const result = await chatService.listConversations();

    expect(conversationApi.fetchList).toHaveBeenCalledWith({ page: 1, per_page: 50 });
    expect(result).toEqual(page);
  });

  it('getConversation 应透传 conversationApi.fetchOne', async () => {
    const conv = makeConversation('c1');
    vi.mocked(conversationApi.fetchOne).mockResolvedValue(conv);

    const result = await chatService.getConversation('c1');

    expect(conversationApi.fetchOne).toHaveBeenCalledWith('c1');
    expect(result).toEqual(conv);
  });

  it('createConversation 无参时应补默认 title + model', async () => {
    const conv = makeConversation('c2');
    vi.mocked(conversationApi.create).mockResolvedValue(conv);

    await chatService.createConversation();

    const payload = vi.mocked(conversationApi.create).mock.calls[0][0] as CreateConversationRequest;
    expect(payload.model).toBe('gpt-4o-mini');
    expect(payload.title).toMatch(/^新会话 \d+$/);
  });

  it('createConversation 显式传入时应保留调用方的 title + model', async () => {
    vi.mocked(conversationApi.create).mockResolvedValue(makeConversation('c3'));
    await chatService.createConversation({ title: '自定义', model: 'gpt-4' });
    expect(vi.mocked(conversationApi.create).mock.calls[0][0]).toMatchObject({
      title: '自定义', model: 'gpt-4',
    });
  });

  it('createAgent 应返回 HttpAgent，url 取 chatStreamUrl，threadId=id，headers 含 Bearer token', () => {
    vi.mocked(chatApi.chatStreamUrl).mockReturnValue('http://localhost:8080/chat');

    const agent = chatService.createAgent('c1', 'jwt-abc');

    expect(chatApi.chatStreamUrl).toHaveBeenCalledOnce();
    expect(agent).toBeInstanceOf(HttpAgent);
    expect(agent instanceof HttpAgent && agent.url).toBe('http://localhost:8080/chat');
    expect(agent.threadId).toBe('c1');
    // HttpAgent headers 注入鉴权（具体断言方式依 @ag-ui/client 实现成员）
  });
});
```

> 注：`createAgent` 的 headers 断言需依 `@ag-ui/client@0.0.57` 的 `HttpAgent` 实例成员实际暴露方式确认（构造参数是否回读）。若实例不暴露 headers 字段，可改为构造 spy 验证传入参数；编码阶段核实。

### 5. `src/test/integration/auth-service.test.ts`（新建）

```ts
// authService 编排测试：mock apis/auth，验证 login 透传且不写 localStorage。
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/apis/auth', () => ({
  authApi: { login: vi.fn() },
}));

import { authService } from '@/services/auth';
import { authApi } from '@/apis/auth';
import type { LoginResponse } from '@/schemas/auth';

describe('authService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('login 应透传 authApi.login 并返回 LoginResponse', async () => {
    const res: LoginResponse = {
      token: 'jwt', expires_in: 3600,
      user: {
        id: 'u1', tenant_id: 't1', username: 'a', role: 'admin', status: 'active',
        created_at: 1, updated_at: 1,
      },
    };
    vi.mocked(authApi.login).mockResolvedValue(res);

    const result = await authService.login({ username: 'a', password: 'p' });

    expect(authApi.login).toHaveBeenCalledWith({ username: 'a', password: 'p' });
    expect(result).toEqual(res);
  });

  it('login 成功后不应写 localStorage（持久化归 store）', async () => {
    vi.mocked(authApi.login).mockResolvedValue({
      token: 'jwt', expires_in: 3600,
      user: { id: 'u1', tenant_id: 't1', username: 'a', role: 'admin', status: 'active', created_at: 1, updated_at: 1 },
    });

    await authService.login({ username: 'a', password: 'p' });

    expect(localStorage.getItem('fac_ai_panel_token')).toBeNull();
    expect(localStorage.getItem('fac_ai_panel_user')).toBeNull();
  });
});
```

---

## 调用关系

```
各被测模块（stores/chat, stores/auth, services/chat, services/auth）
   ▲
   │ mock 下一层（services / apis）
   │
测试文件
   ├─ unit/chat-store.test.ts        mock @/services/chat
   ├─ unit/auth-store.test.ts        mock @/services/auth + jsdom localStorage
   ├─ integration/chat-service.test.ts  mock @/apis/chat + @/apis/conversation
   └─ integration/auth-service.test.ts  mock @/apis/auth
```

---

## 验收

完成步骤 01–06 后，依次执行：

```bash
# 1. 类型检查（必须全绿——本计划的起点就是编译红，终点是编译绿）
npx tsc -b

# 2. 单元 + 集成测试
npx vitest run

# 3. lint（可选，确认无新增告警）
npm run lint

# 4. selfcheck（依赖方向 / 契约同步 / 领域规则）
python .agents/skills/facai-selfcheck/scripts/selfcheck.py
```

**验收标准**：
- `tsc -b` 零错误（旧的 16 个错误全部消除）。
- `vitest run` 全绿；旧测试的失败用例被重写覆盖，新 auth 领域测试通过。
- 手动冒烟（可选）：`npm run dev` → 访问 `/chat` 未登录跳 `/login` → 登录后回到 `/chat` → 刷新页面登录态保持 → 会话切换从空白对话开始。

---

## 设计要点

1. **测试夹具对齐新 schema**：`makeConversation` 必须填齐 snake_case 必填字段（`tenant_id` / `model` / `status` / `max_turns` / `max_cost_usd` / `total_turns` / `total_cost_usd` / `created_at` / `updated_at`），否则 TS 报错；`created_at` / `updated_at` 是 `number`（int64 ms），非字符串。
2. **`selectConversation` 同步用例**：旧测试验证「加载历史 + 竞态保护」，新测试验证「同步切换且不调 service」——`expect(chatService.getConversation).not.toHaveBeenCalled()` 是关键断言，确保不再触发任何异步加载。
3. **auth-store 测试覆盖 localStorage 全链路**：login 写、logout 清、bootstrap 读、JSON 损坏容错。jsdom 提供 localStorage，`beforeEach` 清空避免串扰。`AUTH_TOKEN_KEY` / `AUTH_USER_KEY` 从 schemas 引入，与生产代码同源常量。
4. **删除 `chat-message-adapter.test.ts`**：被测文件已删，留着只会编译红；同步删除保持测试集与源码一致。
5. **service 测试 mock apis 而非下层 service**：`chat-service.test.ts` mock `@/apis/chat` + `@/apis/conversation` 两个 apis（因 service 编排两者）；`createAgent` 用例验证 `chatStreamUrl()` + `threadId` + token 注入，是 ADR-004 §7 的测试保障。
6. **`authService` 测试验证「不写 localStorage」**：这是分层约束（service 无状态）的测试守护——若有人误在 service 写 localStorage，测试即失败。关键断言 `expect(localStorage.getItem(...)).toBeNull()`。
