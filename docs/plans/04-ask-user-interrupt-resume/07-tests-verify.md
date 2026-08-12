# 步骤 07：测试 + 全量验证

> 文件：`src/test/unit/adapt-messages-cross-batch.test.ts`、`src/test/component/f-ai-chat/ask-user-card.test.tsx`
> 依赖：[步骤 01-06](./README.md) 全部

---

## 目标

新增跨 batch 匹配单测 + AskUserCard 单测；全量编译 + vitest + selfcheck 验证整条链路。

---

## 模块结构

```
src/test/
├── unit/
│   └── adapt-messages-cross-batch.test.ts     [新增] 跨 batch tool_result + ask_user 映射
└── component/f-ai-chat/
    └── ask-user-card.test.tsx                 [新增] 卡片两态 + 三类型提交回调
```

---

## 核心定义

### 1. adapt-messages-cross-batch.test.ts

```typescript
import { describe, it, expect } from 'vitest';
import { adaptMessages } from '@/pages/chat/adapt-messages';
import type { MessageRecord } from '@/schemas/chat';

describe('adaptMessages 跨 batch 匹配', () => {
  it('ask_user tool_use 在 batch N，tool_result 在 batch N+1，应匹配回填 result', () => {
    const records: MessageRecord[] = [
      // batch 1：user 消息
      makeRecord('u1', 'user', [{ type: 'text', text: 'hi' }], 1),
      // batch 2：assistant 调用 ask_user
      makeRecord('a1', 'assistant', [{
        type: 'tool_use', id: 'call_001', name: 'ask_user',
        input: { question: '你叫什么？', type: 'text' },
      }], 2),
      // batch 3：tool（用户回答的 tool_result）
      makeRecord('t1', 'tool', [{
        type: 'tool_result', tool_use_id: 'call_001',
        content: '张三', is_error: false,
      }], 3),
    ];

    const result = adaptMessages(records);

    // batch 2 的 assistant 消息应含 ask_user 类型 ContentItem，且 result 已回填
    const batch2Msg = result.find((m) => m.id === 'batch-2');
    expect(batch2Msg).toBeDefined();
    const askUserItem = (batch2Msg!.content as any[]).find((i) => i.type === 'ask_user');
    expect(askUserItem).toBeDefined();
    expect(askUserItem.id).toBe('call_001');
    expect(askUserItem.result).toBe('张三'); // 跨 batch 回填
  });

  it('ask_user tool_use 无配对 tool_result（中断未回答），result 应为 undefined', () => {
    const records: MessageRecord[] = [
      makeRecord('u1', 'user', [{ type: 'text', text: 'hi' }], 1),
      makeRecord('a1', 'assistant', [{
        type: 'tool_use', id: 'call_002', name: 'ask_user',
        input: { question: '选哪个？', type: 'single_select', options: ['A', 'B'] },
      }], 2),
      // 无 batch 3 的 tool_result（waiting 态未回答）
    ];

    const result = adaptMessages(records);
    const batch2Msg = result.find((m) => m.id === 'batch-2');
    const askUserItem = (batch2Msg!.content as any[]).find((i) => i.type === 'ask_user');
    expect(askUserItem.result).toBeUndefined();
    expect(askUserItem.args.type).toBe('single_select');
    expect(askUserItem.args.options).toEqual(['A', 'B']);
  });

  it('普通工具调用仍走 custom_tool_call（不被误映射为 ask_user）', () => {
    const records: MessageRecord[] = [
      makeRecord('a1', 'assistant', [{
        type: 'tool_use', id: 'call_003', name: 'search',
        input: { query: 'test' },
      }], 1),
      makeRecord('t1', 'tool', [{
        type: 'tool_result', tool_use_id: 'call_003',
        content: 'result', is_error: false,
      }], 1),
    ];

    const result = adaptMessages(records);
    const msg = result[0];
    const toolItem = (msg.content as any[]).find((i) => i.type === 'custom_tool_call');
    expect(toolItem).toBeDefined();
    expect(toolItem.name).toBe('search');
    expect(toolItem.result).toBe('result');
  });
});
```

### 2. ask-user-card.test.tsx

```typescript
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import AskUserCard from '@/components/f-ai-chat/renderers/ask-user-card';
import type { AskUserCardProps } from '@/components/f-ai-chat/types';

const baseProps = (overrides?: Partial<AskUserCardProps>): AskUserCardProps => ({
  id: 'call_001',
  args: { question: '你叫什么？', type: 'text' },
  conversationStatus: 'active',
  onSubmit: vi.fn(),
  ...overrides,
});

describe('AskUserCard', () => {
  it('无 result + 非 running → 可交互（渲染提交按钮）', () => {
    render(<AskUserCard {...baseProps()} />);
    expect(screen.getByText('你叫什么？')).toBeDefined();
    expect(screen.getByRole('textbox')).toBeDefined();
    expect(screen.getByText('提交')).toBeDefined();
  });

  it('有 result → disabled（无提交按钮，展示 result）', () => {
    render(<AskUserCard {...baseProps({ result: '张三' })} />);
    expect(screen.queryByText('提交')).toBeNull(); // 无提交按钮
    expect(screen.getByText(/张三/)).toBeDefined(); // 展示 result
  });

  it('conversationStatus=running → disabled（即使无 result）', () => {
    render(<AskUserCard {...baseProps({ conversationStatus: 'running' })} />);
    expect(screen.queryByText('提交')).toBeNull();
  });

  it('text 类型提交 → onSubmit 收到 string', () => {
    const onSubmit = vi.fn();
    render(<AskUserCard {...baseProps({ onSubmit })} />);
    const textarea = screen.getByRole('textbox');
    fireEvent.change(textarea, { target: { value: '李四' } });
    fireEvent.click(screen.getByText('提交'));
    expect(onSubmit).toHaveBeenCalledWith('李四');
  });

  it('single_select 类型提交 → onSubmit 收到 string', () => {
    const onSubmit = vi.fn();
    render(<AskUserCard {...baseProps({
      args: { question: '选哪个？', type: 'single_select', options: ['A', 'B'] },
      onSubmit,
    })} />);
    fireEvent.click(screen.getByText('A'));
    fireEvent.click(screen.getByText('提交'));
    expect(onSubmit).toHaveBeenCalledWith('A');
  });

  it('multi_select 类型提交 → onSubmit 收到 string[]', () => {
    const onSubmit = vi.fn();
    render(<AskUserCard {...baseProps({
      args: { question: '多选？', type: 'multi_select', options: ['X', 'Y', 'Z'] },
      onSubmit,
    })} />);
    fireEvent.click(screen.getByText('X'));
    fireEvent.click(screen.getByText('Z'));
    fireEvent.click(screen.getByText('提交'));
    expect(onSubmit).toHaveBeenCalledWith(['X', 'Z']);
  });
});
```

### 3. 辅助工厂函数（测试 fixture）

```typescript
function makeRecord(
  id: string, role: string, content: ContentBlock[], batch: number,
): MessageRecord {
  return {
    id, tenant_id: '1', conversation_id: 'conv1',
    role, content, created_at: Date.now(), updated_at: Date.now(),
    batch, turn: 0,
  };
}
```

---

## 验收方式

### 编译验证

```bash
npx tsc -b
```

确认无类型错误（AgUiChatRunState 扩展、AskUserCardProps、ResumeEntry 等新类型正确消费）。

### 单元测试

```bash
npx vitest run
```

确认新增的 `adapt-messages-cross-batch.test.ts` 和 `ask-user-card.test.tsx` 全部通过，且不破坏既有测试。

### 全量自检

```bash
python .agents/skills/facai-selfcheck/scripts/selfcheck.py
```

确认：依赖方向合规（components 不依赖 services/stores）、错误处理规范（onError 已注入）、契约同步（spec/f-ai-chat.md / spec/chat.md 已对齐 ADR-005）。

### 手动验收（可选）

1. 发送消息触发 ask_user 中断 → RUN_FINISHED{interrupt} → 卡片出现、输入框锁定
2. 卡片填写提交 → resume 恢复 run → 正常流式回复
3. 刷新页面 → 历史消息含 ask_user tool_use → 卡片以 disabled 态展示（有 result）/ 可交互态展示（无 result）
4. running 态发送消息 → 输入框禁用 / 后端 422 → Toast.error 可见

---

## 设计要点

1. **跨 batch 测试是核心验收点**：ask_user 的 tool_use 和 tool_result 天然跨 batch（用户回答在下一轮），旧逻辑同 batch 匹配必然漏配。测试用 batch 2 + batch 3 的数据验证回填。

2. **AskUserCard 测试覆盖三类型 × 两态**：text / single_select / multi_select 的提交回调分别验证 payload 类型（string / string / string[]）；可交互 / disabled 两态验证按钮有无 + result 展示。

3. **conversationStatus='running' disable 测试**：验证 ADR-005 §5 补充的 disable 条件——running 态即使无 result 也禁用。

4. **测试归口**：adapt-messages 纯函数测试归 `test/unit/`（无 React 渲染）；AskUserCard 组件测试归 `test/component/f-ai-chat/`（需 RTL 渲染），符合 test-rule 分层。

5. **既有测试不破坏**：ag-ui-adapter.test.ts / use-ag-ui-chat.test.ts / f-ai-chat.test.tsx 需确认 AgUiChatRunState 扩展 'waiting' 不破坏既有断言；adapt-messages.test.ts 需确认跨 batch 改动后既有用例仍通过。
