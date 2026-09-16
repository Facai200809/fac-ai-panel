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

  it('reasoning 块 → type=reasoning ContentItem（保留原始顺序）', () => {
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
    // 不丢失 reasoning 块，且保留原始顺序（不聚合轮数、不排序）
    expect(items.map((i) => i.type)).toEqual(['reasoning', 'message']);
    expect(items[0].count).toBeUndefined();
    expect(items[0].content![0]).toEqual({ type: 'output_text', text: '我先分析用户意图。' });
  });

  it('同一 batch 多条 reasoning 块各自独立、保留原始顺序（不做聚合）', () => {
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
    // 两条 reasoning 独立成项，不聚合，也不标注 count
    expect(items.map((i) => i.type)).toEqual(['reasoning', 'reasoning', 'message']);
    expect(items.every((i) => i.count === undefined)).toBe(true);
    expect(items[0].content![0].text).toBe('第一轮思考。');
    expect(items[1].content![0].text).toBe('第二轮思考。');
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
    const items = result[0].content as Array<{ type: string; result?: string }>;
    // tool_call：同 id merge 到单条（含 result），保留原始顺序：文本在前、工具在后
    expect(items).toHaveLength(2);
    expect(items[0].type).toBe('message');
    expect(items[1].type).toBe('tool_call');
    expect(items[1].result).toBe('HTTP 403');
  });

  it('tool_result 先于 tool_use 返回（同毫秒落库、/message/list 乱序）→ 顺序无关配对，不卡 loading', () => {
    // 复现线上 bug：/message/list 按 updated_at DESC 返回且无次级排序，同一毫秒落库的
    // tool_use / tool_result 对可能 result 记录排在 use 之前；前端按 created_at 稳定排序后
    // 仍保持该错序（created_at 相同 → 保留数组原相对顺序）。
    const records = [
      makeRecord(
        't1',
        'tool',
        [{ type: 'tool_result', tool_use_id: 'call_00', content: '{"ok":true}', is_error: false }],
        { batch: 1 },
      ),
      makeRecord(
        'm1',
        'assistant',
        [
          { type: 'tool_use', id: 'call_00', name: 'web_search', input: { q: 'wiki' } },
          { type: 'text', text: '搜完了' },
        ],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    expect(result).toHaveLength(1);
    const items = result[0].content as Array<{ type: string; id?: string; result?: string; is_error?: boolean }>;
    const tc = items.find((i) => i.type === 'tool_call' && i.id === 'call_00');
    // 预扫描 resultById 回填：result 即便先到也不漏配，tool_call 不卡 loading
    expect(tc).toBeDefined();
    expect(tc!.result).toBe('{"ok":true}');
    expect(tc!.is_error).toBe(false);
  });

  it('tool_result 与 tool_use 跨 batch → 仍按 id 配对回填（resultById 预扫描索引跨 batch 生效）', () => {
    const records = [
      makeRecord(
        't1',
        'tool',
        [{ type: 'tool_result', tool_use_id: 'call_x', content: '跨批结果', is_error: false }],
        { batch: 9 },
      ),
      makeRecord(
        'm1',
        'assistant',
        [{ type: 'tool_use', id: 'call_x', name: 'search', input: { q: '1' } }],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    // 纯 tool_result 的 batch=9 记录无展示项，被空 batch 丢弃；tool_use 所在的 batch=1 合并为一条
    expect(result).toHaveLength(1);
    const items = result[0].content as Array<{ type: string; id?: string; result?: string }>;
    const tc = items.find((i) => i.type === 'tool_call' && i.id === 'call_x');
    expect(tc).toBeDefined();
    expect(tc!.result).toBe('跨批结果');
  });

  it('ask_user 的 tool_result 先返回 → 预扫描回填 result（卡片直接已选态）', () => {
    const records = [
      makeRecord(
        't1',
        'tool',
        [{ type: 'tool_result', tool_use_id: 'ask_00', content: '张三', is_error: false }],
        { batch: 1 },
      ),
      makeRecord(
        'm1',
        'assistant',
        [{ type: 'tool_use', id: 'ask_00', name: 'ask_user', input: { question: '你叫什么？', type: 'text' } }],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    const items = result[0].content as Array<{ type: string; id?: string; result?: string }>;
    const ask = items.find((i) => i.type === 'ask_user' && i.id === 'ask_00');
    expect(ask).toBeDefined();
    expect(ask!.result).toBe('张三');
  });

  it('content 保留后端原始块顺序：message → tool_call → ask_user → message（不做排序）', () => {
    const records = [
      makeRecord(
        'm1',
        'assistant',
        [
          { type: 'text', text: '先说明' },
          { type: 'tool_use', id: 'call_00', name: 'web_search', input: { q: 'wiki' } },
          { type: 'tool_use', id: 'ask_00', name: 'ask_user', input: { question: '继续吗？', type: 'text' } },
          { type: 'text', text: '再补充' },
        ],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    const items = result[0].content as Array<{ type: string }>;
    expect(items.map((i) => i.type)).toEqual(['message', 'tool_call', 'ask_user', 'message']);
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

  it('孤儿 tool_result（无匹配 tool_use）被丢弃（不产生展示项）', () => {
    const records = [
      makeRecord(
        'm1',
        'tool',
        [{ type: 'tool_result', tool_use_id: 'orphan_01', content: '结果', is_error: false }],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    // 孤儿子结果无 tool_use 可合并 → 整批无内容，不生成消息
    expect(result).toHaveLength(0);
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
          { type: 'tool_use', id: 'call_00', name: 'search', input: { query: '你好' } },
        ],
        { batch: 1, created_at: 1787120500918 },
      ),
      makeRecord('T', 'tool', [{ type: 'tool_result', tool_use_id: 'call_00', content: '已向用户致以问候…', is_error: false }], {
        batch: 1,
        created_at: 1787120500965,
      }),
    ];
    const result = adaptMessages(records);
    // 正确时序：用户提问在前，AI 回复（reasoning+tool+text）散列为一条在后
    expect(result).toHaveLength(2);
    expect(result[0].role).toBe('user');
    expect(result[0].content).toBe('你好');
    // 第二条是散列的 assistant 消息，内容按 processed 顺序：reasoning → tool_call → message
    const items = result[1].content as Array<{ type: string; count?: number }>;
    expect(items.map((i) => i.type)).toEqual(['reasoning', 'tool_call', 'message']);
  });

  it('tool_use name=finish → 丢弃：不生成 tool_call，其 tool_result 按孤儿丢弃', () => {
    const records = [
      makeRecord(
        'm1',
        'assistant',
        [
          { type: 'tool_use', id: 'finish_1', name: 'finish', input: { summary: '已完成' } },
          { type: 'text', text: '已回复' },
        ],
        { batch: 1 },
      ),
      makeRecord(
        't1',
        'tool',
        [{ type: 'tool_result', tool_use_id: 'finish_1', content: 'ok', is_error: false }],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    const items = result[0].content as Array<{ type: string; id?: string }>;
    // finish 不渲染：不出现 finish 的 tool_call，对应的 tool_result 也不强造展示项
    expect(items.map((i) => i.type)).toEqual(['message']);
    expect(items.some((i) => i.id === 'finish_1')).toBe(false);
  });

  it('artifact 块 → 同一 batch 内聚合为一个 type=artifact ContentItem（ADR-016 决策 3）', () => {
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
    // 与流式通道 withUpsertArtifact 粒度对齐：产物合并为一项，项位置取首个 artifact 块的位置
    expect(items.map((i) => i.type)).toEqual(['message', 'artifact']);
    expect(items[1].artifacts).toEqual([
      { path: 'bubble-sort-tutorial.html', suffix: 'html', size: '32K' },
      { path: 'bubble-sort.css' },
    ]);
  });

  it('artifact 同 path 重复出现 → 不新增条目，仅更新 size', () => {
    const records = [
      makeRecord(
        'm1',
        'assistant',
        [
          { type: 'artifact', path: 'deck.pptx', suffix: 'pptx', size: '1K' },
          { type: 'artifact', path: 'deck.pptx', suffix: 'pptx', size: '255.4K' },
        ],
        { batch: 1 },
      ),
    ];
    const result = adaptMessages(records);
    const items = result[0].content as Array<{ type: string; artifacts?: { path: string; suffix?: string; size?: string }[] }>;
    expect(items).toHaveLength(1);
    // path / suffix 取首次值，size 取最新
    expect(items[0].artifacts).toEqual([{ path: 'deck.pptx', suffix: 'pptx', size: '255.4K' }]);
  });

  it('artifact 跨 batch → 各自聚合，不塞进同一条消息', () => {
    const records = [
      makeRecord('m1', 'assistant', [{ type: 'artifact', path: 'a.md' }], { batch: 1, created_at: 100 }),
      makeRecord('m2', 'assistant', [{ type: 'artifact', path: 'b.pptx' }], { batch: 2, created_at: 200 }),
    ];
    const result = adaptMessages(records);
    expect(result).toHaveLength(2);
    const first = result[0].content as Array<{ type: string; artifacts?: { path: string }[] }>;
    const second = result[1].content as Array<{ type: string; artifacts?: { path: string }[] }>;
    expect(first[0].artifacts).toEqual([{ path: 'a.md' }]);
    expect(second[0].artifacts).toEqual([{ path: 'b.pptx' }]);
  });

  it('user 消息含 file 块 → content 改为 ContentItem[]（message 项 + file 项，与流式粒度对齐）', () => {
    const records = [
      makeRecord('m1', 'user', [
        { type: 'text', text: '请分析这份报告' },
        { type: 'file', path: 'files/report.pdf' },
        { type: 'file', path: 'files/data.csv' },
      ]),
    ];
    const result = adaptMessages(records);
    expect(result).toHaveLength(1);
    expect(result[0].role).toBe('user');
    const items = result[0].content as Array<{
      type: string;
      role?: string;
      content?: { type: string; text: string }[];
      path?: string;
    }>;
    expect(items.map((i) => i.type)).toEqual(['message', 'file', 'file']);
    expect(items[0].content?.[0]).toEqual({ type: 'output_text', text: '请分析这份报告' });
    expect(items[1]).toEqual({ type: 'file', path: 'files/report.pdf' });
    expect(items[2]).toEqual({ type: 'file', path: 'files/data.csv' });
  });

  it('user 消息含 file 块但无 text 块 → 仍输出 message 项（空文本）+ file 项', () => {
    const records = [
      makeRecord('m1', 'user', [{ type: 'file', path: 'files/only.pdf' }]),
    ];
    const result = adaptMessages(records);
    const items = result[0].content as Array<{ type: string; content?: { type: string; text: string }[] }>;
    expect(items.map((i) => i.type)).toEqual(['message', 'file']);
    expect(items[0].content?.[0].text).toBe('');
  });

  it('user 消息无 file 块 → 保持纯文本 string（不回退）', () => {
    const records = [
      makeRecord('m1', 'user', [{ type: 'text', text: '普通提问' }]),
    ];
    const result = adaptMessages(records);
    expect(result[0].content).toBe('普通提问');
  });

  it('user 消息含 file 块 → 不破坏后续 assistant batch 散列', () => {
    const records = [
      makeRecord('u1', 'user', [{ type: 'file', path: 'files/a.xlsx' }, { type: 'text', text: '分析' }]),
      makeRecord('a1', 'assistant', [{ type: 'text', text: '结果如下' }], { batch: 1 }),
    ];
    const result = adaptMessages(records);
    expect(result).toHaveLength(2);
    expect(result[0].role).toBe('user');
    expect(Array.isArray(result[0].content)).toBe(true);
    expect(result[1].role).toBe('assistant');
    const aItems = result[1].content as Array<{ type: string }>;
    expect(aItems).toHaveLength(1);
    expect(aItems[0].type).toBe('message');
  });
});
