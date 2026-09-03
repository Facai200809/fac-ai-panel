// adaptMessages 跨 batch tool_result 匹配 + ask_user 映射测试（ADR-005）。
// 验证：ask_user tool_use 在 batch N、tool_result 在 batch N+1 时仍能匹配回填 result。
import { describe, it, expect } from 'vitest';
import { adaptMessages } from '@/pages/chat/adapt-messages';
import type { AdaptedContentItem } from '@/pages/chat/adapt-messages';
import type { ContentBlock, MessageRecord } from '@/schemas/chat';

/** 构造 MessageRecord 夹具 */
function makeRecord(
  id: string,
  role: string,
  content: ContentBlock[],
  batch?: number,
): MessageRecord {
  return {
    id,
    tenant_id: 't1',
    conversation_id: 'c1',
    role,
    content,
    created_at: 1723334400000,
    updated_at: 1723334400000,
    batch,
  };
}

describe('adaptMessages 跨 batch 匹配', () => {
  it('ask_user tool_use 在 batch N，tool_result 在 batch N+1，应匹配回填 result', () => {
    const records: MessageRecord[] = [
      // batch 1：user 消息
      makeRecord('u1', 'user', [{ type: 'text', text: 'hi' }]),
      // batch 2：assistant 调用 ask_user
      makeRecord(
        'a1',
        'assistant',
        [
          {
            type: 'tool_use',
            id: 'call_001',
            name: 'ask_user',
            input: { question: '你叫什么？', type: 'text' },
          },
        ],
        2,
      ),
      // batch 3：tool（用户回答的 tool_result）
      makeRecord(
        't1',
        'tool',
        [
          {
            type: 'tool_result',
            tool_use_id: 'call_001',
            content: '张三',
            is_error: false,
          },
        ],
        3,
      ),
    ];

    const result = adaptMessages(records);

    // batch 2 的 assistant 消息应含 ask_user 类型 ContentItem，且 result 已跨 batch 回填
    const batch2Msg = result.find((m) => m.id === 'batch-2');
    expect(batch2Msg).toBeDefined();
    const items = batch2Msg!.content as AdaptedContentItem[];
    const askUserItem = items.find((i) => i.type === 'ask_user');
    expect(askUserItem).toBeDefined();
    expect(askUserItem!.id).toBe('call_001');
    expect(askUserItem!.result).toBe('张三'); // 跨 batch 回填
  });

  it('ask_user tool_use 无配对 tool_result（中断未回答），result 应为 undefined', () => {
    const records: MessageRecord[] = [
      makeRecord('u1', 'user', [{ type: 'text', text: 'hi' }]),
      makeRecord(
        'a1',
        'assistant',
        [
          {
            type: 'tool_use',
            id: 'call_002',
            name: 'ask_user',
            input: { question: '选哪个？', type: 'single_select', options: ['A', 'B'] },
          },
        ],
        2,
      ),
      // 无 batch 3 的 tool_result（waiting 态未回答）
    ];

    const result = adaptMessages(records);
    const batch2Msg = result.find((m) => m.id === 'batch-2');
    expect(batch2Msg).toBeDefined();
    const items = batch2Msg!.content as AdaptedContentItem[];
    const askUserItem = items.find((i) => i.type === 'ask_user');
    expect(askUserItem).toBeDefined();
    expect(askUserItem!.result).toBeUndefined();
    expect(askUserItem!.args?.type).toBe('single_select');
    expect(askUserItem!.args?.options).toEqual(['A', 'B']);
  });

  it('普通工具调用仍走 tool_call_group（不被误映射为 ask_user）', () => {
    const records: MessageRecord[] = [
      makeRecord(
        'a1',
        'assistant',
        [
          {
            type: 'tool_use',
            id: 'call_003',
            name: 'search',
            input: { query: 'test' },
          },
        ],
        1,
      ),
      makeRecord(
        't1',
        'tool',
        [
          {
            type: 'tool_result',
            tool_use_id: 'call_003',
            content: 'result',
            is_error: false,
          },
        ],
        1,
      ),
    ];

    const result = adaptMessages(records);
    const items = result[0]!.content as AdaptedContentItem[];
    // 单个工具调用 → 平铺为单条 tool_call（含 result 回填），不被误映射为 ask_user
    const toolCall = items.find((i) => i.type === 'tool_call');
    expect(toolCall).toBeDefined();
    expect(toolCall!.name).toBe('search');
    expect(toolCall!.result).toBe('result');
  });

  it('ask_user 的 args 从 input 对象正确解析', () => {
    const records: MessageRecord[] = [
      makeRecord(
        'a1',
        'assistant',
        [
          {
            type: 'tool_use',
            id: 'call_004',
            name: 'ask_user',
            input: { question: '多选？', type: 'multi_select', options: ['X', 'Y', 'Z'] },
          },
        ],
        1,
      ),
    ];

    const result = adaptMessages(records);
    const items = result[0]!.content as AdaptedContentItem[];
    const askUserItem = items.find((i) => i.type === 'ask_user');
    expect(askUserItem).toBeDefined();
    expect(askUserItem!.args?.question).toBe('多选？');
    expect(askUserItem!.args?.type).toBe('multi_select');
    expect(askUserItem!.args?.options).toEqual(['X', 'Y', 'Z']);
  });

  it('ask_user input 缺省字段给安全默认值', () => {
    const records: MessageRecord[] = [
      makeRecord(
        'a1',
        'assistant',
        [
          {
            type: 'tool_use',
            id: 'call_005',
            name: 'ask_user',
            input: {},
          },
        ],
        1,
      ),
    ];

    const result = adaptMessages(records);
    const items = result[0]!.content as AdaptedContentItem[];
    const askUserItem = items.find((i) => i.type === 'ask_user');
    expect(askUserItem).toBeDefined();
    expect(askUserItem!.args?.question).toBe('');
    expect(askUserItem!.args?.type).toBe('text');
  });
});
