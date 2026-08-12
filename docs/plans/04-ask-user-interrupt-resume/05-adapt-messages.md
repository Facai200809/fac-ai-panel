# 步骤 05：adapt-messages 跨 batch 匹配 + ask_user 映射

> 文件：`src/pages/chat/adapt-messages.ts`
> 依赖：[步骤 01](./01-schemas.md)（AskUserArgs / AskUserMessage 类型）

---

## 目标

改造 `adaptMessages`：tool_result 从「同 batch 匹配」改为「跨 batch 匹配」；ask_user 的 `tool_use` 块映射为 `type:'ask_user'` ContentItem（而非普通 `custom_tool_call`），配对的 `tool_result` 回填 result。

---

## 模块结构

```
src/pages/chat/
└── adapt-messages.ts           [改造] 跨 batch tool_result 匹配 + ask_user 映射
```

---

## 核心定义

### 1. AdaptedContentItem 扩展

`AdaptedContentItem` 新增 `ask_user` 类型所需字段：

```typescript
import type { AskUserArgs } from '@/schemas/chat';

export type AdaptedContentItem = {
  type: string;
  role?: string;
  content?: Array<{ type: string; text?: string }>;
  call_id?: string;
  name?: string;
  input?: string;
  result?: string;
  // ── ask_user 专用（ADR-005）──
  id?: string;       // = tool_use_id = call_id（AskUserMessage.id）
  args?: AskUserArgs; // ask_user 参数（question / type / options）
};
```

### 2. 跨 batch tool_result 匹配

当前逻辑（同 batch 内匹配）改为全局 map 匹配。核心改动：维护一个 `Map<string, AdaptedContentItem>` 索引所有 `tool_use` 项，`tool_result` 查此 map（不限于当前 batch）。

```typescript
export function adaptMessages(records: MessageRecord[]): AdaptedMessage[] {
  const messages: AdaptedMessage[] = [];
  let currentBatch: { key: string | number; items: AdaptedContentItem[]; createdAt: number } | null = null;

  // ── 跨 batch 索引：tool_use_id → ContentItem（全局，不随 flush 清除）──
  const toolUseIndex = new Map<string, AdaptedContentItem>();

  const flushBatch = () => {
    //（与现有逻辑一致，currentBatch.items push 到 messages）
    currentBatch = null;
  };

  for (const record of records) {
    const role = adaptRole(record.role);
    if (role === 'system') continue;

    if (role === 'user') {
      flushBatch();
      //（与现有逻辑一致）
    } else {
      // assistant / tool → 按 batch 聚合
      const batchKey = record.batch ?? `nobatch-${record.id}`;
      if (!currentBatch || currentBatch.key !== batchKey) {
        flushBatch();
        currentBatch = { key: batchKey, items: [], createdAt: record.created_at };
      }

      for (const block of record.content) {
        if (block.type === 'text') {
          //（与现有逻辑一致）
        } else if (block.type === 'tool_use') {
          if (block.name === 'ask_user') {
            // ── ask_user：映射为 AskUserMessage ContentItem ──
            const askUserItem: AdaptedContentItem = {
              type: 'ask_user',
              id: block.id,
              call_id: block.id,
              args: parseAskUserArgs(block.input),
            };
            currentBatch.items.push(askUserItem);
            toolUseIndex.set(block.id, askUserItem);
          } else {
            // ── 普通工具调用：映射为 custom_tool_call（与现有逻辑一致）──
            const toolItem: AdaptedContentItem = {
              type: 'custom_tool_call',
              call_id: block.id,
              name: block.name,
              input: typeof block.input === 'string' ? block.input : JSON.stringify(block.input),
            };
            currentBatch.items.push(toolItem);
            toolUseIndex.set(block.id, toolItem);
          }
        } else if (block.type === 'tool_result') {
          // ── 跨 batch 匹配：查全局索引 ──
          const matched = toolUseIndex.get(block.tool_use_id);
          if (matched) {
            matched.result = block.content;
          } else {
            // 孤儿 tool_result：作为独立项展示
            currentBatch.items.push({
              type: 'custom_tool_call',
              call_id: block.tool_use_id,
              name: 'tool_result',
              input: '',
              result: block.content,
            });
          }
        }
      }
    }
  }

  flushBatch();
  return messages;
}
```

### 3. parseAskUserArgs 辅助函数

```typescript
/**
 * 从 tool_use.input（unknown 类型）解析 AskUserArgs。
 * input 可能是对象（{question, type, options}）或 JSON 字符串。
 */
function parseAskUserArgs(input: unknown): AskUserArgs {
  const parsed =
    typeof input === 'string' ? safeParseJson(input) : (input as Record<string, unknown> | null);
  if (!parsed) return { question: '', type: 'text' };
  return {
    question: typeof parsed.question === 'string' ? parsed.question : '',
    type: parsed.type === 'single_select' || parsed.type === 'multi_select' ? parsed.type : 'text',
    options: Array.isArray(parsed.options) ? parsed.options.filter((o): o is string => typeof o === 'string') : undefined,
  };
}
```

---

## 调用关系

```
adapt-messages.ts
  ├── toolUseIndex (Map) ── 跨 batch 匹配 tool_result
  ├── parseAskUserArgs ── ask_user tool_use.input → AskUserArgs
  └── (输出) AdaptedMessage[] 含 type:'ask_user' ContentItem ──► FAiChat initialMessages
                                                                  └──► buildContentItemRenderer['ask_user'] ──► AskUserCard
```

---

## 设计要点

1. **跨 batch 匹配用全局 Map 索引**：ask_user 的 tool_use 在 batch N、用户回答的 tool_result 在 batch N+1（不同 MessageRecord）。旧逻辑「同 batch 内匹配」会漏配，导致 AskUserCard 无 result = 可交互（实际已回答）。全局 `toolUseIndex` 在遇到 tool_use 时写入、遇到 tool_result 时查表，自然覆盖跨 batch 场景。Map 中的对象引用与 flush 后 `messages` 中的引用相同，`matched.result = ...` 直接生效。

2. **ask_user tool_use 映射为 `type:'ask_user'` 而非 `custom_tool_call`**：这样 Semi 的 `renderDialogueContentItem` map 可以按 `'ask_user'` key 注册 AskUserCard 渲染器，与普通工具调用（`custom_tool_call`）分流。`id` 和 `call_id` 都设为 `block.id`，保证 resume 时 interruptId 一致。

3. **parseAskUserArgs 防御性解析**：`tool_use.input` 类型为 `unknown`（schemas 定义），可能是对象也可能是 JSON 字符串（取决于后端序列化方式）。统一用 safeParseJson 处理，缺省字段给安全默认值（question='' / type='text'）。

4. **孤儿 tool_result 仍按 custom_tool_call 渲染**：找不到配对 tool_use 的 tool_result（历史数据不完整或异常），作为普通工具结果展示，不强行映射为 ask_user。

5. **toolUseIndex 不随 flush 清除**：这是跨 batch 匹配的关键——tool_use 在 batch N 被 flush 到 messages 后，索引仍保留其引用，batch N+1 的 tool_result 仍能找到它。整个 adaptMessages 函数结束后 Map 自然释放。
