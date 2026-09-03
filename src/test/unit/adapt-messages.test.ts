// adaptMessages 单元测试：验证 batch 聚合 / role 映射 / tool_result 匹配 / 孤儿处理 / system 跳过。
import { describe, it, expect } from 'vitest';
import { adaptMessages, adaptRole, extractText } from '@/pages/chat/adapt-messages';
import type { ContentBlock, MessageRecord } from '@/schemas/chat';

/** 构造 MessageRecord 夹具 */
function makeRecord(
  id: string,
  role: string,
  content: ContentBlock[],
  opts: Partial<Pick<MessageRecord, 'batch' | 'created_at' | 'turn'>> = {},
): MessageRecord {
  return {
    id,
    tenant_id: 't1',
    conversation_id: 'c1',
    role,
    content,
    created_at: 1723334400000,
    updated_at: 1723334400000,
    turn: 0,
    ...opts,
  };
}

describe('adaptRole', () => {
  it('human/user → user', () => {
    expect(adaptRole('human')).toBe('user');
    expect(adaptRole('user')).toBe('user');
  });

  it('ai/assistant/tool → assistant（tool 按 assistant 处理避免 avatar 报错）', () => {
    expect(adaptRole('ai')).toBe('assistant');
    expect(adaptRole('assistant')).toBe('assistant');
    expect(adaptRole('tool')).toBe('assistant');
  });

  it('system 原样返回', () => {
    expect(adaptRole('system')).toBe('system');
  });
});

describe('extractText', () => {
  it('从 ContentBlock[] 提取 text 块拼接', () => {
    const blocks: ContentBlock[] = [
      { type: 'text', text: 'hello' },
      { type: 'tool_use', id: 't1', name: 'search', input: {} },
      { type: 'text', text: ' world' },
    ];
    expect(extractText(blocks)).toBe('hello world');
  });

  it('无 text 块时返回空字符串', () => {
    const blocks: ContentBlock[] = [
      { type: 'tool_use', id: 't1', name: 'search', input: {} },
    ];
    expect(extractText(blocks)).toBe('');
  });
});

describe('adaptMessages', () => {
  it('user 消息 → 独立 Semi Message（content 为 string）', () => {
    const records = [makeRecord('m1', 'user', [{ type: 'text', text: '你好' }])];
    const result = adaptMessages(records);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      id: 'm1',
      role: 'user',
      content: '你好',
      status: 'completed',
      createdAt: 1723334400000,
    });
  });

  it('assistant 消息 → ContentItem[] 格式（type=message）', () => {
    const records = [
      makeRecord('m1', 'assistant', [{ type: 'text', text: '回复' }], { batch: 1 }),
    ];
    const result = adaptMessages(records);
    expect(result).toHaveLength(1);
    expect(result[0].role).toBe('assistant');
    expect(Array.isArray(result[0].content)).toBe(true);
    const items = result[0].content as Array<{ type: string }>;
    expect(items[0].type).toBe('message');
  });

  it('reasoning 块 → type=reasoning ContentItem（首个平铺为单条，保持插入顺序）', () => {
    const records = [
      makeRecord(
        'm1',
        'assistant',
        [
          { type: 'reasoning', reasoning: '我先分析用户意图。' },
          { type: 'text', text: '最终回复' },
        ],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    const items = result[0].content as Array<{
      type: string;
      content?: Array<{ type: string; text?: string }>;
      count?: number;
    }>;
    // 首个 reasoning 平铺为单条（count 未标注），按出现顺序排在 text 前
    expect(items.map((i) => i.type)).toEqual(['reasoning', 'message']);
    expect(items[0].count).toBeUndefined();
    expect(items[0].content![0]).toEqual({ type: 'output_text', text: '我先分析用户意图。' });
  });

  it('同一 batch 相邻多条 reasoning 块折叠为一条（count 标注轮数）', () => {
    const records = [
      makeRecord(
        'm1',
        'assistant',
        [
          { type: 'reasoning', reasoning: '第一轮思考。' },
          { type: 'reasoning', reasoning: '第二轮思考。' },
          { type: 'text', text: '最终回复' },
        ],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    const items = result[0].content as Array<{
      type: string;
      content?: Array<{ type: string; text?: string }>;
      count?: number;
    }>;
    // 相邻两条 reasoning 折叠为一条，count = 轮数，排在 text 前
    expect(items.map((i) => i.type)).toEqual(['reasoning', 'message']);
    expect(items[0].count).toBe(2);
    expect(items[0].content!.map((c) => c.text)).toEqual(['第一轮思考。', '第二轮思考。']);
  });

  it('photo 相邻 reasoning 后被 text 隔断再出现 → 独立平铺，不并入前组', () => {
    const records = [
      makeRecord(
        'm1',
        'assistant',
        [
          { type: 'reasoning', reasoning: 'A' },
          { type: 'text', text: '正文' },
          { type: 'reasoning', reasoning: 'C' },
        ],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    const items = result[0].content as Array<{ type: string }>;
    // text 隔断 → C 独立平铺，不与 A 折叠
    expect(items.map((i) => i.type)).toEqual(['reasoning', 'message', 'reasoning']);
  });

  it('同一 batch 的 assistant + tool 合并为一条 Message', () => {
    const records = [
      makeRecord(
        'm1',
        'assistant',
        [
          { type: 'text', text: '我来搜索' },
          { type: 'tool_use', id: 'call_00', name: 'web_search', input: { q: 'wiki' } },
        ],
        { batch: 1 },
      ),
      makeRecord(
        'm2',
        'tool',
        [{ type: 'tool_result', tool_use_id: 'call_00', content: 'HTTP 403', is_error: false }],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    // 合并为一条 assistant 消息
    expect(result).toHaveLength(1);
    expect(result[0].role).toBe('assistant');
    const items = result[0].content as Array<{ type: string; id?: string; result?: string; children?: Array<{ id?: string; result?: string }> }>;
    // 应包含：message（先出现）+ 工具调用（单个 → 平铺为单条 tool_call，含回填 result）
    expect(items).toHaveLength(2);
    expect(items[0].type).toBe('message');
    expect(items[1].type).toBe('tool_call');
    expect(items[1].id).toBe('call_00');
    expect(items[1].result).toBe('HTTP 403');
  });

  it('content 展示顺序：按原始出现顺序自然平铺，相邻两层工具调用折叠为组', () => {
    const records = [
      makeRecord(
        'm1',
        'assistant',
        [
          { type: 'text', text: '先说明' },
          { type: 'tool_use', id: 'call_00', name: 'search', input: { q: 'a' } },
          { type: 'tool_use', id: 'call_01', name: 'read_file', input: { path: 'a' } },
          { type: 'tool_use', id: 'call_02', name: 'ask_user', input: { question: '继续吗？', type: 'text' } },
          { type: 'text', text: '再补充' },
        ],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    const items = result[0].content as Array<{ type: string }>;
    // text[0] → call_00/call_01 相邻两连折叠为组 → ask_user（平铺）→ text(再补充)
    expect(items.map((i) => i.type)).toEqual(['message', 'tool_call_group', 'ask_user', 'message']);
  });

  it('不同 batch 的 assistant 消息不合并', () => {
    const records = [
      makeRecord('m1', 'assistant', [{ type: 'text', text: 'batch1' }], { batch: 1 }),
      makeRecord('m2', 'assistant', [{ type: 'text', text: 'batch2' }], { batch: 2 }),
    ];
    const result = adaptMessages(records);
    expect(result).toHaveLength(2);
  });

  it('user → assistant(batch=1) → user → assistant(batch=2) 正确交替', () => {
    const records = [
      makeRecord('u1', 'user', [{ type: 'text', text: 'Q1' }]),
      makeRecord('a1', 'assistant', [{ type: 'text', text: 'A1' }], { batch: 1 }),
      makeRecord('u2', 'user', [{ type: 'text', text: 'Q2' }]),
      makeRecord('a2', 'assistant', [{ type: 'text', text: 'A2' }], { batch: 2 }),
    ];
    const result = adaptMessages(records);
    expect(result).toHaveLength(4);
    expect(result[0].role).toBe('user');
    expect(result[1].role).toBe('assistant');
    expect(result[2].role).toBe('user');
    expect(result[3].role).toBe('assistant');
  });

  it('system 消息跳过（不展示）', () => {
    const records = [
      makeRecord('s1', 'system', [{ type: 'text', text: 'system prompt' }]),
      makeRecord('u1', 'user', [{ type: 'text', text: 'hello' }]),
    ];
    const result = adaptMessages(records);
    expect(result).toHaveLength(1);
    expect(result[0].role).toBe('user');
  });

  it('孤儿 tool_result（无匹配 tool_use）作为独立 tool_call_group 展示', () => {
    const records = [
      makeRecord(
        'm1',
        'tool',
        [{ type: 'tool_result', tool_use_id: 'orphan_01', content: '结果', is_error: false }],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    expect(result).toHaveLength(1);
    const items = result[0].content as Array<{ type: string; id?: string; result?: string; children?: Array<{ id?: string; result?: string }> }>;
    expect(items[0].type).toBe('tool_call_group');
    expect(items[0].children![0].id).toBe('orphan_01');
    expect(items[0].children![0].result).toBe('结果');
  });

  it('batch=null 的消息各自独立（不合并）', () => {
    const records = [
      makeRecord('m1', 'assistant', [{ type: 'text', text: 'A' }], { batch: null }),
      makeRecord('m2', 'assistant', [{ type: 'text', text: 'B' }], { batch: null }),
    ];
    const result = adaptMessages(records);
    expect(result).toHaveLength(2);
  });

  it('空数组返回空数组', () => {
    expect(adaptMessages([])).toEqual([]);
  });

  it('tool_use.input 对象解析为 args 字段', () => {
    const records = [
      makeRecord(
        'm1',
        'assistant',
        [{ type: 'tool_use', id: 'c1', name: 'search', input: { query: 'test', limit: 5 } }],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    const items = result[0].content as Array<{ type: string; args?: Record<string, unknown> }>;
    // 单个工具调用 → 平铺为单条 tool_call，args 直接挂在项上
    expect(items[0].type).toBe('tool_call');
    expect(items[0].args).toEqual({ query: 'test', limit: 5 });
  });

  it('后端乱序返回（同 batch 终稿 text 排最前）应按 created_at 归并为正确对话次序', () => {
    // 实测：/api/message/list 返回顺序可能与真实时序不一致——
    // assistant 终稿 text（问候）是 created_at 最新的一条却被排最前，若信任数组序会先 flush 成独立消息。
    const records = [
      makeRecord('A', 'assistant', [{ type: 'text', text: '已向用户致以问候…' }], {
        batch: 1,
        created_at: 1787120501011,
      }),
      makeRecord('U', 'user', [{ type: 'text', text: '你好' }], {
        created_at: 1787120500818,
        turn: null,
      }),
      makeRecord(
        'B',
        'assistant',
        [
          { type: 'reasoning', reasoning: '用户只是说你好，直接回复即可。' },
          { type: 'tool_use', id: 'call_00', name: 'finish', input: { summary: '已向用户致以问候…' } },
        ],
        { batch: 1, created_at: 1787120500918 },
      ),
      makeRecord('T', 'tool', [{ type: 'tool_result', tool_use_id: 'call_00', content: '已向用户致以问候…', is_error: false }], {
        batch: 1,
        created_at: 1787120500965,
      }),
    ];
    const result = adaptMessages(records);
    // 正确时序：用户提问在前，AI 回复（reasoning+tool+text）聚合为一条在后
    expect(result).toHaveLength(2);
    expect(result[0].role).toBe('user');
    expect(result[0].content).toBe('你好');
    // 第二条是聚合的 assistant 消息，content 按出现顺序：reasoning → 单条 tool_call → message
    const items = result[1].content as Array<{ type: string; count?: number }>;
    expect(items.map((i) => i.type)).toEqual(['reasoning', 'tool_call', 'message']);
  });

  it('artifact 块 → 逐条平铺为 type=artifact ContentItem，固定排在 content 末尾', () => {
    const records = [
      makeRecord(
        'm1',
        'assistant',
        [
          { type: 'text', text: '以下是生成的教程。' },
          { type: 'artifact', path: 'bubble-sort-tutorial.html', suffix: 'html', size: '32K' },
          // 旧数据（仅 path）也应兼容保留
          { type: 'artifact', path: 'bubble-sort.css' },
        ],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    expect(result).toHaveLength(1);
    const items = result[0].content as Array<{ type: string; artifacts?: { path: string; suffix?: string; size?: string }[] }>;
    // 每个 artifact 块独立平铺为一条，保持相对顺序，固定排在 message 之后
    expect(items.map((i) => i.type)).toEqual(['message', 'artifact', 'artifact']);
    expect(items[1].artifacts).toEqual([{ path: 'bubble-sort-tutorial.html', suffix: 'html', size: '32K' }]);
    expect(items[2].artifacts).toEqual([{ path: 'bubble-sort.css' }]);
  });
});
