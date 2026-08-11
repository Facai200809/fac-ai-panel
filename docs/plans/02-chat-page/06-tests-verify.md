# 步骤 06：测试与验收

> 文件：`src/test/unit/chat-message-adapter.test.ts`、`src/test/unit/chat-store.test.ts`、`src/test/integration/chat-service.test.ts`
> 依赖：[步骤 01–05](./README.md) 全部

---

## 目标

为数据层（adapter / store / service）补充归口测试，覆盖核心行为；最后跑 `tsc` + `vitest` + selfcheck 验收全链路。

> 测试规范见 `test-rule.md`：测试统一归口 `src/test/`，业务源码不散落测试；按功能点拆分文件；apis 层用 `vi.mock`，不 mock 被测对象本身。

---

## 模块结构

```
src/test/
├── unit/
│   ├── chat-message-adapter.test.ts   ← adaptMessages 纯函数（字段映射 / 空数组）
│   └── chat-store.test.ts             ← useChatStore 动作（mock chatService）
└── integration/
    └── chat-service.test.ts           ← chatService 编排（mock @/apis/chat）
```

---

## 测试用例设计

### `src/test/unit/chat-message-adapter.test.ts`

被测：`adaptMessages`（`pages/chat/message-adapter.ts`，纯函数）。

```ts
describe('adaptMessages', () => {
  it('应把 ChatMessage[] 映射为 Semi Message[]，保留 id/role/content/status', () => {
    // 给定一条 user + 一条 assistant 历史消息
    // 期望输出字段一一对应
  });
  it('空数组应返回空数组', () => { /* ... */ });
  it('应保留 failed / cancelled 等终态 status 透传', () => { /* ... */ });
});
```

### `src/test/unit/chat-store.test.ts`

被测：`useChatStore`（mock `@/services/chat`）。

```ts
vi.mock('@/services/chat', () => ({ chatService: { /* vi.fn 占位 */ } }));

describe('useChatStore', () => {
  beforeEach(() => { /* 重置 store + 清 mock */ });

  it('init 应加载会话列表并默认选中首个 + 加载其消息', () => { /* ... */ });
  it('init 无会话时应保持 activeConversationId=null', () => { /* ... */ });
  it('selectConversation 应清旧消息、置 loading、加载新消息并复位 loading', () => { /* ... */ });
  it('selectConversation 应有切换竞态保护（旧请求不覆盖新会话）', () => { /* ... */ });
  it('createConversation 应前置新会话并置为激活、清空 messages', () => { /* ... */ });
  it('removeConversation 删除非激活项不影响激活态', () => { /* ... */ });
  it('removeConversation 删除激活项应重选首个或进入空态', () => { /* ... */ });
});
```

### `src/test/integration/chat-service.test.ts`

被测：`chatService`（mock `@/apis/chat`，验证编排逻辑）。

```ts
vi.mock('@/apis/chat', () => ({ chatApi: { /* vi.fn 占位，含 messagesStreamUrl */ } }));

describe('chatService', () => {
  beforeEach(() => vi.clearAllMocks());

  it('listConversations / getMessages 应透传 chatApi 对应方法', () => { /* ... */ });
  it('createConversation 应把 CreateConversationResponse 补 messageCount:0 转为 Conversation', () => { /* ... */ });
  it('removeConversation / stopGeneration 应透传 chatApi', () => { /* ... */ });
  it('createAgent 应返回 HttpAgent，url 含正确会话端点，threadId 为会话 ID', () => {
    // chatApi.messagesStreamUrl.mockReturnValue('/api/chat/conversations/c1/messages')
    // const agent = chatService.createAgent('c1')
    // 期望 agent instanceof HttpAgent；agent.url === '...'；agent.threadId === 'c1'
  });
});
```

> `createAgent` 测试断言 `HttpAgent` 实例的 `url` / `threadId`，不发起真实 SSE。

---

## 调用关系

```
schemas ──┐
apis ─────┤  vi.mock('@/apis/chat')
services ─┼──────────────────→ integration/chat-service.test.ts
stores ───┤  vi.mock('@/services/chat')
          ├──────────────────→ unit/chat-store.test.ts
pages/adapter ──────────────→ unit/chat-message-adapter.test.ts
```

---

## 验收

```bash
# 1. 类型检查（tsconfig 已设 noEmit）
npx tsc -b

# 2. 单测 + 集成测试
npx vitest run

# 3. 自检（依赖红线 + 测试归口 + 契约同步 + 编译）
python .agents/skills/facai-selfcheck/scripts/selfcheck.py
```

**验收标准**：

- `tsc -b` 零错误（含严格类型、无 `as any` / `@ts-ignore`）。
- `vitest run` 全绿，覆盖 adapter / store / service 核心路径。
- selfcheck 无 FAIL（依赖方向、import 风格、测试归口、编译）。
- 页面手测（`npm run dev`）：
  - 挂载后加载会话列表 + 默认选中首个 + 加载消息。
  - 历史区点击切换会话 → 消息更新。
  - 输入消息发送 → FAiChat 流式逐字渲染（需后端 / mock SSE）。
  - 停止生成 → 占位消息置 cancelled。
  - 新建 / 删除会话正常。

---

## 设计要点

1. **分层 mock**：adapter 测试不 mock（纯函数）；store 测 mock service；service 测 mock apis。遵循 test-rule §3「mock apis 层，不 mock 被测对象」。
2. **store 测试需重置**：Zustand store 是单例，每个 `it` 前需重置 state（调 `useChatStore.setState(initial)` 或重新导入）。
3. **createAgent 测实例属性**：`HttpAgent` 构造后 `url` / `threadId` 为公开属性（见 `@ag-ui/client` 类型），可直接断言，不需触发 `runAgent`。
4. **页面组件测试不在本步骤**：chat 页面强依赖 router / store / FAiChat（含 Semi），组件级测试成本高；首版以数据层测试 + 手测验收，页面组件测试留待后续。
5. **契约同步**：实现后若导出标识符（如 `chatApi.messagesStreamUrl`）与 `spec/chat.md` 列举的 `chatApi.sendMessage` 形态不同，selfcheck 的 `contract_sync` 会提示——届时经 `/facai-contract` 更新契约（把 `sendMessage` 语义改为 `messagesStreamUrl` + HttpAgent 消费的说明）。
