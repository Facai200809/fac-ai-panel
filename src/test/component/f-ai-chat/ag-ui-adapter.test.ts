// ag-ui-adapter.test.ts
// ag-ui-adapter 纯函数单测：验证 ag-ui 事件 → Semi ContentItem 的结构转换契约，
// 覆盖 messageId 内容项 / 查找替换原语 / 工具调用去重（ADR-006 防御机制）。
import { describe, it, expect } from 'vitest';

import {
  createUserMessage,
  createAssistantPlaceholder,
  buildTextContentItem,
  appendToolCallToGroup,
  withToolCallResultInGroup,
  buildReasoningContentItem,
  appendContentItem,
  replaceLastContentItemOfType,
  withStatus,
  withSortedContent,
  findMessageWithContentItem,
  replaceContentItemById,
  generateMessageId,
} from '@/components/f-ai-chat/ag-ui-adapter';
import type { SemiMessage } from '@/components/f-ai-chat/ag-ui-adapter';

// ContentItem 是联合类型，测试中按需断言为具体结构（非 as any，为具体窄形状断言）
type TextContentItem = {
  type: string;
  role: string;
  content: { type: string; text: string }[];
};
type ToolCallGroupContentItem = {
  type: string;
  children: { id: string; type: string; name: string; args?: Record<string, unknown>; result?: string; is_error?: boolean }[];
};
type ReasoningContentItem = {
  type: string;
  content: { type: string; text: string }[];
};

/** 构造带 messageId 内容项的助手消息（供查找原语测试） */
function makeAssistantWithItem(messageId: string, text = 'hello'): SemiMessage {
  const msg = createAssistantPlaceholder();
  return replaceContentItemById(msg, messageId, buildTextContentItem(text, messageId));
}

describe('ag-ui-adapter', () => {
  describe('createUserMessage', () => {
    it('传入文本时应生成 role=user、status=completed 的消息且 content 含文本', () => {
      const msg = createUserMessage('hello');
      expect(msg.role).toBe('user');
      expect(msg.status).toBe('completed');
      expect(msg.content).toBe('hello');
      expect(typeof msg.id).toBe('string');
      expect(msg.id.length).toBeGreaterThan(0);
    });
  });

  describe('createAssistantPlaceholder', () => {
    it('应生成 role=assistant、status=in_progress、content 为空数组的占位消息', () => {
      const msg = createAssistantPlaceholder();
      expect(msg.role).toBe('assistant');
      expect(msg.status).toBe('in_progress');
      expect(msg.content).toEqual([]);
    });
  });

  describe('buildTextContentItem', () => {
    it('应将文本包装为 type=message，内部 output_text.text 与入参一致', () => {
      const item = buildTextContentItem('accumulated text') as TextContentItem;
      expect(item.type).toBe('message');
      expect(item.role).toBe('assistant');
      expect(item.content[0].type).toBe('output_text');
      expect(item.content[0].text).toBe('accumulated text');
    });

    it('携带 messageId 时内容项带 id（运行时通道防御查找键）', () => {
      const item = buildTextContentItem('hello', 'msg-1') as TextContentItem & { id?: string };
      expect(item.id).toBe('msg-1');
    });

    it('不带 messageId 时内容项无 id（历史通道旧结构）', () => {
      const item = buildTextContentItem('hello') as TextContentItem & { id?: string };
      expect(item.id).toBeUndefined();
    });
  });

  describe('buildReasoningContentItem', () => {
    it('应将思考文本包装为 type=reasoning，内部含 output_text', () => {
      const item = buildReasoningContentItem('thinking...') as ReasoningContentItem;
      expect(item.type).toBe('reasoning');
      expect(item.content[0].type).toBe('output_text');
      expect(item.content[0].text).toBe('thinking...');
    });

    it('携带 messageId 时内容项带 id（运行时通道防御查找键）', () => {
      const item = buildReasoningContentItem('think', 'msg-r1') as ReasoningContentItem & { id?: string };
      expect(item.id).toBe('msg-r1');
    });
  });

  describe('appendToolCallToGroup', () => {
    it('应将工具调用追加到 tool_call_group（无 group 时新建）', () => {
      const msg = createAssistantPlaceholder();
      const next = appendToolCallToGroup(msg, 'id1', 'search', { q: 'a' }) as unknown as { content: ToolCallGroupContentItem[] };
      expect(next.content).toHaveLength(1);
      expect(next.content[0].type).toBe('tool_call_group');
      expect(next.content[0].children).toHaveLength(1);
      expect(next.content[0].children[0].id).toBe('id1');
      expect(next.content[0].children[0].name).toBe('search');
      expect(next.content[0].children[0].args).toEqual({ q: 'a' });
    });

    it('已有 group 时追加到 children 而非新建', () => {
      const msg = createAssistantPlaceholder();
      const step1 = appendToolCallToGroup(msg, 'id1', 'search', {});
      const step2 = appendToolCallToGroup(step1, 'id2', 'fetch', {}) as unknown as { content: ToolCallGroupContentItem[] };
      expect(step2.content).toHaveLength(1);
      expect(step2.content[0].children).toHaveLength(2);
    });

    it('同 toolCallId 重复追加应去重（更新 name/args 而非新增，防重连重复事件）', () => {
      const msg = createAssistantPlaceholder();
      const step1 = appendToolCallToGroup(msg, 'id1', 'search', { q: 'a' });
      const step2 = appendToolCallToGroup(step1, 'id1', 'search', { q: 'updated' }) as unknown as { content: ToolCallGroupContentItem[] };
      expect(step2.content).toHaveLength(1); // 不新增 group
      expect(step2.content[0].children).toHaveLength(1); // 不新增 child
      expect(step2.content[0].children[0].args).toEqual({ q: 'updated' }); // 更新 args
    });
  });

  describe('withToolCallResultInGroup', () => {
    it('应在 group children 中匹配 toolCallId 并回填 result + is_error', () => {
      const msg = createAssistantPlaceholder();
      const withGroup = appendToolCallToGroup(msg, 'id1', 'search', { q: 'a' });
      const withResult = withToolCallResultInGroup(withGroup, 'id1', '{"ok":true}', false) as unknown as { content: ToolCallGroupContentItem[] };
      expect(withResult.content[0].children[0].result).toBe('{"ok":true}');
      expect(withResult.content[0].children[0].is_error).toBe(false);
    });
  });

  describe('appendContentItem', () => {
    it('应不可变追加：返回新对象，原消息不变，content 长度 +1', () => {
      const msg = createAssistantPlaceholder();
      const item = buildTextContentItem('hi');
      const next = appendContentItem(msg, item);
      expect(next).not.toBe(msg);
      expect(msg.content).toEqual([]);
      expect((next.content as unknown[]).length).toBe(1);
    });
  });

  describe('replaceLastContentItemOfType', () => {
    it('应替换尾部匹配 type 的 item', () => {
      const placeholder = createAssistantPlaceholder();
      const withOld = appendContentItem(placeholder, buildTextContentItem('old'));
      const replaced = replaceLastContentItemOfType(
        withOld,
        'message',
        buildTextContentItem('new'),
      ) as { content: TextContentItem[] };
      expect(replaced.content.length).toBe(1);
      expect(replaced.content[0].content[0].text).toBe('new');
    });

    it('未找到匹配 type 时应追加新 item', () => {
      const placeholder = createAssistantPlaceholder();
      const withText = appendContentItem(placeholder, buildTextContentItem('a'));
      const result = replaceLastContentItemOfType(
        withText,
        'reasoning',
        buildReasoningContentItem('think'),
      );
      expect((result.content as unknown[]).length).toBe(2);
    });

    it('content 非数组（string）时应初始化为含新 item 的数组', () => {
      const msg = createUserMessage('plain text');
      const result = replaceLastContentItemOfType(
        msg,
        'message',
        buildTextContentItem('x'),
      );
      expect(Array.isArray(result.content)).toBe(true);
      expect((result.content as unknown[]).length).toBe(1);
    });
  });

  describe('findMessageWithContentItem', () => {
    it('应命中 content 含指定 messageId 内容项的消息', () => {
      const holder = makeAssistantWithItem('msg-1', 'hello');
      const chats = [createUserMessage('hi'), holder];
      expect(findMessageWithContentItem(chats, 'msg-1')).toBe(holder);
    });

    it('未命中（孤儿 delta，未收到过对应 START）应返回 undefined', () => {
      const chats = [createUserMessage('hi'), createAssistantPlaceholder()];
      expect(findMessageWithContentItem(chats, 'msg-orphan')).toBeUndefined();
    });

    it('content 为 string（非数组）的消息不会被误命中', () => {
      const chats = [createUserMessage('hi')];
      expect(findMessageWithContentItem(chats, 'x')).toBeUndefined();
    });
  });

  describe('replaceContentItemById', () => {
    it('按 messageId 替换已有内容项（文本增量更新）', () => {
      const msg = makeAssistantWithItem('msg-1', 'old');
      const next = replaceContentItemById(msg, 'msg-1', buildTextContentItem('new', 'msg-1')) as { content: TextContentItem[] };
      expect(next.content).toHaveLength(1);
      expect(next.content[0].content[0].text).toBe('new');
    });

    it('未找到 messageId 时兜底追加新项（STARTED 幂等兜底）', () => {
      const msg = makeAssistantWithItem('msg-1', 'old');
      const next = replaceContentItemById(msg, 'msg-2', buildTextContentItem('new', 'msg-2'));
      expect((next.content as unknown[]).length).toBe(2);
    });
  });

  describe('withStatus', () => {
    it('应更新消息 status 且不修改原消息', () => {
      const msg = createAssistantPlaceholder();
      const updated = withStatus(msg, 'completed');
      expect(updated.status).toBe('completed');
      expect(msg.status).toBe('in_progress');
    });
  });

  describe('generateMessageId', () => {
    it('多次调用应生成不同的 ID', () => {
      const a = generateMessageId();
      const b = generateMessageId();
      expect(a).not.toBe(b);
    });
  });

  describe('withSortedContent', () => {
    it('应按 reasoning → tool_call_group → ask_user → message 排序（稳定）', () => {
      // 构造乱序 content：message → ask_user → tool_call_group → reasoning → message
      let msg = createAssistantPlaceholder();
      msg = appendContentItem(msg, buildTextContentItem('t1'));
      msg = {
        ...msg,
        content: [
          ...(msg.content as unknown[]),
          { type: 'ask_user', id: 'ask_1', args: { question: 'q', type: 'text' } },
        ],
      } as typeof msg;
      msg = appendToolCallToGroup(msg, 'call_1', 'search', {});
      msg = appendContentItem(msg, buildReasoningContentItem('think'));
      msg = appendContentItem(msg, buildTextContentItem('t2'));

      const sorted = withSortedContent(msg);
      const types = (sorted.content as { type: string }[]).map((c) => c.type);
      expect(types).toEqual(['reasoning', 'tool_call_group', 'ask_user', 'message', 'message']);
    });

    it('content 为 string（非数组）时应原样返回', () => {
      const msg = createUserMessage('plain');
      expect(withSortedContent(msg)).toBe(msg);
    });
  });
});
