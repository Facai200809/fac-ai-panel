# 步骤 06：测试与验收

> 文件：`src/test/component/f-ai-chat/` 下的测试文件
> 依赖：[步骤 01](./01-types.md)–[05](./05-index.md)（全部实现步骤）

---

## 目标

为 `f-ai-chat` 组件编写单元测试与组件测试，验证核心行为契约（事件映射、受控/半受控、发送/停止、渲染覆盖）。最后运行 `tsc` 与 `vitest` 验收。

---

## 模块结构

```
src/test/component/f-ai-chat/
├── ag-ui-adapter.test.ts       # adapter 纯函数单测
├── use-ag-ui-chat.test.ts       # hook 状态机测试
└── f-ai-chat.test.tsx           # 组件渲染测试
```

---

## 测试用例

### ag-ui-adapter.test.ts

| 用例 | 输入 | 断言 |
|------|------|------|
| `createUserMessage` 生成正确结构 | `'hello'` | `role='user'`、`status='completed'`、`content` 含文本 |
| `createAssistantPlaceholder` 初始为 in_progress | RunStartedEvent mock | `role='assistant'`、`status='in_progress'`、`content=[]` |
| `buildTextContentItem` 包装文本 | `'accumulated text'` | `type='message'`、内部 `output_text.text` 匹配 |
| `buildToolCallContentItem` 包装工具调用 | `('id1', 'search', {q:'a'})` | `type='custom_tool_call'`、`name='search'`、`input` 为 JSON 字符串 |
| `withToolCallResult` 附加结果 | `(item, '{"ok":true}')` | `result` 字段存在 |
| `appendContentItem` 不可变追加 | `(msg, item)` | 返回新对象，原 msg 不变，content 长度 +1 |
| `replaceLastContentItemOfType` 替换尾部匹配 | `(msg, 'message', newItem)` | 尾部 item 被替换，非匹配项不变 |

### use-ag-ui-chat.test.ts

| 用例 | 场景 | 断言 |
|------|------|------|
| 半受控初始消息 | `initialMessages=[…]` | `chats` 初始等于 `initialMessages` |
| sendMessage 追加用户消息 | 调 `sendMessage('hi')` | `chats` 末尾出现 `role='user'` 消息 |
| RUN_STARTED 后 generating=true | 模拟 subscriber 回调 | `generating===true`、占位消息 `status='in_progress'` |
| RUN_FINISHED 后 generating=false | 模拟回调 | `generating===false`、占位消息 `status='completed'` |
| RUN_ERROR 触发 onError | 模拟回调 | `onError` 被调用、占位消息 `status='failed'` |
| stopGenerate 置 cancelled | 调 `stopGenerate()` | 占位消息 `status='cancelled'`、`generating===false` |
| 防重入 | `generating=true` 时再 `sendMessage` | 不触发 `runAgent` |
| 完全受控模式 | 传 `controlledChats` | `onChatsChange` 被调用，`internalChats` 不变 |

> hook 测试用 `@testing-library/react` 的 `renderHook`。

### f-ai-chat.test.tsx

| 用例 | 场景 | 断言 |
|------|------|------|
| 最小用法渲染 | `<FAiChat agent={mockAgent} />` | 不报错，渲染 `AIChatDialogue` + `AIChatInput` |
| agent 为空渲染空态 | `agent={undefined}` | 渲染 `Empty` 组件 |
| renderers 覆盖生效 | 传 `renderers.toolCall` 自定义 | 自定义渲染被调用（mock 函数断言） |
| dialogueProps 透传 | `dialogueProps={{ align: 'leftAlign' }}` | `AIChatDialogue` 收到 `align='leftAlign'` |
| inputProps 透传 | `inputProps={{ placeholder: 'test' }}` | `AIChatInput` 收到 placeholder |

> 组件测试用 `@testing-library/react` 的 `render` + `vi.mock` 桩 Semi 组件。

---

## Mock 策略

```typescript
// Mock AbstractAgent
const mockAgent = {
  threadId: 'test-thread',
  messages: [],
  isRunning: false,
  runAgent: vi.fn().mockResolvedValue({}),
  abortRun: vi.fn(),
  subscribe: vi.fn(() => ({ unsubscribe: vi.fn() })),
} as unknown as AbstractAgent;
```

- **adapter 测试**：纯函数，不需 mock，直接输入输出断言。
- **hook 测试**：mock `AbstractAgent`，手动调用 subscriber 回调模拟事件流。
- **组件测试**：可 `vi.mock('@douyinfe/semi-ui')` 桩 `AIChatDialogue`/`AIChatInput` 验证 props 传递；或用真实 Semi 组件 + jsdom 验证渲染（视测试速度取舍）。

---

## 验收命令

```bash
# 类型检查
npx tsc -b

# 运行测试
npx vitest run src/test/component/f-ai-chat

# 全量自检（含编译 + 契约同步 + 依赖方向）
python .agents/skills/facai-selfcheck/scripts/selfcheck.py
```

---

## 验收标准

- [ ] `npx tsc -b` 零类型错误
- [ ] `npx vitest run src/test/component/f-ai-chat` 全部通过
- [ ] `selfcheck.py` 20 PASS / 0 FAIL
- [ ] `FAiChat` 最小用法 `<FAiChat agent={agent} />` 可渲染（手动在 chat 页面验证）
- [ ] `f-ai-chat/` 无 import `services`/`stores`/`pages`/`router`（依赖方向红线）
- [ ] 无硬编码 hex 颜色（领域规则）
- [ ] 无 `as any`/`as unknown as`/`@ts-ignore`（编码红线）
