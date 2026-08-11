// ag-ui-adapter.test.ts
// ag-ui-adapter 纯函数单测：验证 ag-ui 事件 → Semi ContentItem 的结构转换契约。
import { describe, it, expect } from 'vitest';

import {
  createUserMessage,
  createAssistantPlaceholder,
  buildTextContentItem,
  buildToolCallContentItem,
  withToolCallResult,
  buildReasoningContentItem,
  appendContentItem,
  replaceLastContentItemOfType,
  withStatus,
  generateMessageId,
} from '@/components/f-ai-chat/ag-ui-adapter';

// ContentItem 是联合类型，测试中按需断言为具体结构（非 as any，为具体窄形状断言）
type TextContentItem = {
  type: string;
  role: string;
  content: { type: string; text: string }[];
};
type ToolCallContentItem = {
  type: string;
  call_id: string;
  name: string;
  input: string;
  result?: string;
};
type ReasoningContentItem = {
  type: string;
  content: { type: string; text: string }[];
};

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
  });

  describe('buildToolCallContentItem', () => {
    it('应包装为 type=custom_tool_call，含 call_id/name，input 为 JSON 字符串', () => {
      const item = buildToolCallContentItem('id1', 'search', { q: 'a' }) as ToolCallContentItem;
      expect(item.type).toBe('custom_tool_call');
      expect(item.call_id).toBe('id1');
      expect(item.name).toBe('search');
      expect(item.input).toBe(JSON.stringify({ q: 'a' }));
      expect(JSON.parse(item.input)).toEqual({ q: 'a' });
    });
  });

  describe('withToolCallResult', () => {
    it('应在工具调用 ContentItem 上附加 result 字段', () => {
      const base = buildToolCallContentItem('id1', 'search', { q: 'a' });
      const withResult = withToolCallResult(base, '{"ok":true}') as ToolCallContentItem;
      expect(withResult.result).toBe('{"ok":true}');
    });
  });

  describe('buildReasoningContentItem', () => {
    it('应将思考文本包装为 type=reasoning，内部含 output_text', () => {
      const item = buildReasoningContentItem('thinking...') as ReasoningContentItem;
      expect(item.type).toBe('reasoning');
      expect(item.content[0].type).toBe('output_text');
      expect(item.content[0].text).toBe('thinking...');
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
});
