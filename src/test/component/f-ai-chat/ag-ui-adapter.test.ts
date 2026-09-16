// ag-ui-adapter.test.ts
// ag-ui-adapter 纯函数单测：验证 ag-ui 事件 → Semi ContentItem 的结构转换契约。
import { describe, it, expect } from 'vitest';

import {
  createUserMessage,
  createUserMessageWithFiles,
  buildFileContentItem,
  createAssistantPlaceholder,
  buildTextContentItem,
  upsertToolCall,
  asToolCallMessage,
  resolveToolCallArgs,
  withToolCallResult,
  buildReasoningContentItem,
  upsertReasoningRounds,
  withUpsertArtifact,
  appendContentItem,
  replaceLastContentItemOfType,
  withStatus,
  generateMessageId,
  interruptToAskUserMessage,
  isAskUserInterrupt,
  findMessageWithContentItem,
  replaceContentItemById,
  mergeSyncedChats,
} from '@/components/f-ai-chat/ag-ui-adapter';

// ContentItem 是联合类型，测试中按需断言为具体结构（非 as any，为具体窄形状断言）
type TextContentItem = {
  type: string;
  role: string;
  content: { type: string; text: string }[];
};
type ToolCallContentItem = {
  type: string;
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
  result?: string;
  is_error?: boolean;
};
type ReasoningContentItem = {
  type: string;
  content: { type: string; text: string }[];
};
type ArtifactItem = {
  type: string;
  artifacts: { path: string; suffix?: string; size?: string }[];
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

  describe('createUserMessageWithFiles（发送带文件：text 块 + file 块）', () => {
    it('应生成 role=user 的消息，content 为 [message 项, ...file 项]，message 内含文本', () => {
      const msg = createUserMessageWithFiles('帮我分析', ['files/a.csv']);
      expect(msg.role).toBe('user');
      expect(msg.status).toBe('completed');
      const items = msg.content as { type: string; role?: string; content?: { type: string; text: string }[]; path?: string }[];
      expect(items).toHaveLength(2);
      expect(items[0].type).toBe('message');
      expect(items[0].role).toBe('user');
      expect(items[0].content?.[0]).toEqual({ type: 'output_text', text: '帮我分析' });
      expect(items[1]).toEqual({ type: 'file', path: 'files/a.csv' });
    });

    it('多个文件时每个 file 各占一项，顺序与入参一致', () => {
      const msg = createUserMessageWithFiles('合并', ['a.pdf', 'b.docx']);
      const files = (msg.content as { type: string; path?: string }[]).filter((c) => c.type === 'file');
      expect(files.map((f) => f.path)).toEqual(['a.pdf', 'b.docx']);
    });

    it('无文件时仅 message 项（文件列表为空）', () => {
      const msg = createUserMessageWithFiles('纯文本', []);
      const items = msg.content as { type: string }[];
      expect(items.map((c) => c.type)).toEqual(['message']);
    });
  });

  describe('buildFileContentItem（file 块内容项）', () => {
    it('应返回 { type:file, path } 结构', () => {
      expect(buildFileContentItem('files/x.xlsx')).toEqual({ type: 'file', path: 'files/x.xlsx' });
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

    it('传入 messageId 时应携带该 id（运行时查找键）', () => {
      const item = buildTextContentItem('hi', 'msg-abc') as TextContentItem & { id?: string };
      expect(item.id).toBe('msg-abc');
    });

    it('未传 messageId（历史通道）时不携带 id', () => {
      const item = buildTextContentItem('hi') as TextContentItem & { id?: string };
      expect(item.id).toBeUndefined();
    });
  });

  describe('upsertToolCall', () => {
    it('无已有项时应追加为独立 tool_call 项', () => {
      const msg = createAssistantPlaceholder();
      const next = upsertToolCall(msg, { id: 'id1', type: 'tool_call', name: 'search', args: { q: 'a' } }) as unknown as { content: ToolCallContentItem[] };
      expect(next.content).toHaveLength(1);
      expect(next.content[0].type).toBe('tool_call');
      expect(next.content[0].name).toBe('search');
      expect(next.content[0].args).toEqual({ q: 'a' });
    });

    it('不同 toolCallId 追加为多个独立项', () => {
      const msg = createAssistantPlaceholder();
      const step1 = upsertToolCall(msg, { id: 'id1', type: 'tool_call', name: 'search', args: {} });
      const step2 = upsertToolCall(step1, { id: 'id2', type: 'tool_call', name: 'fetch', args: {} }) as unknown as { content: ToolCallContentItem[] };
      expect(step2.content).toHaveLength(2);
    });

    it('同 toolCallId 原位更新而非新增（重连去重），且保留已回填的 result', () => {
      const msg = createAssistantPlaceholder();
      const step1 = upsertToolCall(msg, { id: 'id1', type: 'tool_call', name: 'search', args: { q: 'a' } });
      const step1WithResult = withToolCallResult(step1, 'id1', '{"ok":true}', false);
      const step2 = upsertToolCall(step1WithResult, { id: 'id1', type: 'tool_call', name: 'search', args: { q: 'b' } }) as unknown as { content: ToolCallContentItem[] };
      const items = step2.content.filter((c) => c.type === 'tool_call');
      expect(items).toHaveLength(1);
      expect(items[0].args).toEqual({ q: 'b' });
      expect(items[0].result).toBe('{"ok":true}');
    });
  });

  describe('asToolCallMessage（Semi ContentItem → tool_call 收窄，upsertToolCall 的反方向）', () => {
    it('应将 upsertToolCall 写入的项原样还原（id / name / args / result / is_error）', () => {
      const msg = createAssistantPlaceholder();
      const withCall = upsertToolCall(msg, { id: 'id1', type: 'tool_call', name: 'search', args: { q: 'a' } });
      const restored = withToolCallResult(withCall, 'id1', '{"ok":true}', true);
      const item = (restored.content as unknown[])[0];

      const toolCall = asToolCallMessage(item as Parameters<typeof asToolCallMessage>[0]);
      expect(toolCall.id).toBe('id1');
      expect(toolCall.type).toBe('tool_call');
      expect(toolCall.name).toBe('search');
      expect(toolCall.args).toEqual({ q: 'a' });
      expect(toolCall.result).toBe('{"ok":true}');
      expect(toolCall.is_error).toBe(true);
    });
  });

  describe('resolveToolCallArgs（工具入参求值优先级，ADR-016 决策 2）', () => {
    it('END 携带非空 args 时以它为权威，忽略 delta 缓冲', () => {
      expect(resolveToolCallArgs({ q: 'end' }, '{"q":"delta"}')).toEqual({ q: 'end' });
    });

    it('END args 为空对象时回退 delta 缓冲（JSON.parse 成功才采用）', () => {
      expect(resolveToolCallArgs({}, '{"q":"delta"}')).toEqual({ q: 'delta' });
      expect(resolveToolCallArgs(undefined, '[1,2]')).toEqual({}); // 解析出数组不采用
      expect(resolveToolCallArgs(undefined, 'half-json')).toEqual({}); // 分片残缺 / 非法 JSON → 空对象，不抛错
    });

    it('END 与缓冲都不可用时返回空对象（与兜底机制引入前行为等价）', () => {
      expect(resolveToolCallArgs(undefined)).toEqual({});
      expect(resolveToolCallArgs(undefined, '')).toEqual({});
    });
  });

  describe('withToolCallResult', () => {
    it('应在顶层 tool_call 中匹配 toolCallId 并回填 result + is_error', () => {
      const msg = createAssistantPlaceholder();
      const withCall = upsertToolCall(msg, { id: 'id1', type: 'tool_call', name: 'search', args: { q: 'a' } });
      const withResult = withToolCallResult(withCall, 'id1', '{"ok":true}', false) as unknown as { content: ToolCallContentItem[] };
      const item = withResult.content.filter((c) => c.type === 'tool_call')[0];
      expect(item.result).toBe('{"ok":true}');
      expect(item.is_error).toBe(false);
    });
  });

  describe('buildReasoningContentItem', () => {
    it('应将思考文本包装为 type=reasoning，内部含 output_text', () => {
      const item = buildReasoningContentItem('thinking...') as ReasoningContentItem;
      expect(item.type).toBe('reasoning');
      expect(item.content[0].type).toBe('output_text');
      expect(item.content[0].text).toBe('thinking...');
    });

    it('传入 messageId 时应携带该 id', () => {
      const item = buildReasoningContentItem('think', 'msg-xyz') as ReasoningContentItem & { id?: string };
      expect(item.id).toBe('msg-xyz');
    });
  });

  describe('upsertReasoningRounds', () => {
    it('应将多轮 reasoning 各自平铺为独立 reasoning 项（不聚合、不标注 count），原有其他项原位保留', () => {
      let msg = createAssistantPlaceholder();
      msg = upsertReasoningRounds(msg, [{ id: 'r1', text: '第1轮' }]);
      msg = appendContentItem(msg, buildTextContentItem('正文'));
      msg = upsertReasoningRounds(msg, [{ id: 'r1', text: '第1轮' }, { id: 'r2', text: '第2轮' }]);

      const out = msg as { content: { type: string; id?: string; count?: number; content: { type: string; text: string }[] }[] };
      const reasons = out.content.filter((c) => c.type === 'reasoning');
      // 两轮各自独立成项，count 均不标注
      expect(reasons).toHaveLength(2);
      expect(reasons.every((r) => r.count === undefined)).toBe(true);
      expect(reasons.every((r) => r.content.length === 1)).toBe(true);
      expect(reasons.map((r) => r.content[0].text)).toEqual(['第1轮', '第2轮']);
      // message 原位保留
      expect(out.content.some((c) => c.type === 'message')).toBe(true);
    });

    it('同 id 重复 upsert 应原位更新文本而非新增（幂等）', () => {
      let msg = createAssistantPlaceholder();
      msg = upsertReasoningRounds(msg, [{ id: 'r1', text: '旧' }]);
      msg = upsertReasoningRounds(msg, [{ id: 'r1', text: '新' }]);
      const out = msg as { content: { type: string; id?: string; content: { type: string; text: string }[] }[] };
      const reasons = out.content.filter((c) => c.type === 'reasoning');
      expect(reasons).toHaveLength(1);
      expect(reasons[0].content[0].text).toBe('新');
    });
  });

  describe('interruptToAskUserMessage', () => {
    it('应将 input_required interrupt 映射为 ask_user 消息（question 从 metadata 取）', () => {
      const msg = interruptToAskUserMessage({
        id: 'int-1',
        reason: 'input_required',
        message: '兜底问题',
        metadata: { question: '确认继续？', type: 'single_select', options: ['是', '否'] },
      } as Parameters<typeof interruptToAskUserMessage>[0]);
      expect(msg.type).toBe('ask_user');
      expect(msg.args.question).toBe('确认继续？');
      expect(msg.args.type).toBe('single_select');
      expect(msg.args.options).toEqual(['是', '否']);
    });

    it('metadata 缺 type / options / question 时按字符串守卫取兜底', () => {
      const msg = interruptToAskUserMessage({
        id: 'int-2',
        reason: 'input_required',
        message: '兜底',
        metadata: undefined,
      } as Parameters<typeof interruptToAskUserMessage>[0]);
      expect(msg.args.question).toBe('兜底');
      expect(msg.args.type).toBeUndefined();
      expect(msg.args.options).toBeUndefined();
    });
  });

  describe('isAskUserInterrupt', () => {
    it('reason=input_required 判定为真，其余为假', () => {
      expect(isAskUserInterrupt({ reason: 'input_required' } as Parameters<typeof isAskUserInterrupt>[0])).toBe(true);
      expect(isAskUserInterrupt({ reason: 'tool_call' } as Parameters<typeof isAskUserInterrupt>[0])).toBe(false);
    });
  });

  describe('内容项顺序（ADR-017 自然序：只保持插入序，不按 type 重排）', () => {
    it('upsertToolCall 新项追加到末尾，不上提到消息顶部', () => {
      let msg = createAssistantPlaceholder();
      msg = upsertReasoningRounds(msg, [{ id: 'r1', text: '思考1' }]);
      msg = appendContentItem(msg, buildTextContentItem('正文1'));
      msg = upsertToolCall(msg, { id: 'call_1', type: 'tool_call', name: 'search', args: {} });
      msg = appendContentItem(msg, buildTextContentItem('正文2'));

      const types = (msg.content as { type: string }[]).map((c) => c.type);
      // 工具项落在「正文1」与「正文2」之间 —— 与事件到达顺序一致
      expect(types).toEqual(['reasoning', 'message', 'tool_call', 'message']);
    });

    it('upsertToolCall 命中已有项时原位更新，不移动下标', () => {
      let msg = createAssistantPlaceholder();
      msg = upsertToolCall(msg, { id: 'call_1', type: 'tool_call', name: 'search', args: {} });
      msg = appendContentItem(msg, buildTextContentItem('正文'));
      msg = upsertToolCall(msg, { id: 'call_1', type: 'tool_call', name: 'search', args: { q: 'x' } });

      const types = (msg.content as { type: string }[]).map((c) => c.type);
      expect(types).toEqual(['tool_call', 'message']);
    });

    it('upsertReasoningRounds 各轮独立成项：老轮原位更新，新轮追加到末尾', () => {
      let msg = createAssistantPlaceholder();
      msg = upsertReasoningRounds(msg, [{ id: 'r1', text: 'a' }]);
      msg = upsertToolCall(msg, { id: 'call_1', type: 'tool_call', name: 'search', args: {} });
      msg = upsertReasoningRounds(msg, [
        { id: 'r1', text: 'a2' },
        { id: 'r2', text: 'b' },
      ]);

      const items = msg.content as { type: string; id?: string }[];
      expect(items.map((c) => c.type)).toEqual(['reasoning', 'tool_call', 'reasoning']);
      expect(items[0].id).toBe('r1');
      expect(items[2].id).toBe('r2');
    });

    it('withUpsertArtifact 新建产物项时落在事件到达位置，不强制排到消息末尾', () => {
      let msg = createAssistantPlaceholder();
      msg = upsertToolCall(msg, { id: 'call_1', type: 'tool_call', name: 'write_file', args: {} });
      msg = withUpsertArtifact(msg, { path: '/a.pptx', suffix: 'pptx' });
      msg = appendContentItem(msg, buildTextContentItem('收尾正文'));

      const types = (msg.content as { type: string }[]).map((c) => c.type);
      expect(types).toEqual(['tool_call', 'artifact', 'message']);
    });

    it('withToolCallResult 回填结果不改变工具项位置', () => {
      let msg = createAssistantPlaceholder();
      msg = appendContentItem(msg, buildTextContentItem('前文'));
      msg = upsertToolCall(msg, { id: 'call_1', type: 'tool_call', name: 'search', args: {} });
      msg = appendContentItem(msg, buildTextContentItem('后文'));
      msg = withToolCallResult(msg, 'call_1', 'ok', false);

      const types = (msg.content as { type: string }[]).map((c) => c.type);
      expect(types).toEqual(['message', 'tool_call', 'message']);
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

  describe('findMessageWithContentItem / replaceContentItemById', () => {
    it('find 应定位 content 含指定 messageId 的助手消息', () => {
      let msg = createAssistantPlaceholder();
      msg = appendContentItem(msg, buildTextContentItem('hello', 'msg-1'));
      const found = findMessageWithContentItem([msg], 'msg-1');
      expect(found).toBe(msg);
    });

    it('find 找不到对应 messageId 时应返回 undefined（孤儿 delta 丢弃依据）', () => {
      let msg = createAssistantPlaceholder();
      msg = appendContentItem(msg, buildTextContentItem('hello', 'msg-1'));
      expect(findMessageWithContentItem([msg], 'msg-unknown')).toBeUndefined();
    });

    it('replace 按 messageId 替换内容项（增量更新）', () => {
      let msg = createAssistantPlaceholder();
      msg = appendContentItem(msg, buildTextContentItem('old', 'msg-1'));
      const next = replaceContentItemById(msg, 'msg-1', buildTextContentItem('new', 'msg-1')) as {
        content: { id?: string; content: { text: string }[] }[];
      };
      expect(next.content).toHaveLength(1);
      expect(next.content[0].id).toBe('msg-1');
      expect(next.content[0].content[0].text).toBe('new');
    });

    it('replace 未找到 messageId 时应追加新项（幂等兜底）', () => {
      const msg = createAssistantPlaceholder();
      const next = replaceContentItemById(msg, 'msg-new', buildTextContentItem('first', 'msg-new'));
      expect((next.content as unknown[]).length).toBe(1);
    });
  });

  describe('mergeSyncedChats（终态历史刷新增量合并，key 稳定防闪烁）', () => {
    it('按同语义（role+文本签名）复用 prev 中消息的 id，而非整体替换成 synced 的 id', () => {
      // 流式阶段 id 是 msg-* 随机值（用户问 + 助手答）
      const prev = [
        createUserMessage('你好'),
        { ...createAssistantPlaceholder(), id: 'msg-stream-assistant', status: 'completed', content: '收到' },
      ] as unknown as { role: string; content: string; id: string; status: string }[];
      const prevUserId = (prev[0] as { id: string }).id;

      // 终态拉回权威历史：语义相同，但 id 是后端 record.id（batch-*）
      const synced = [
        { id: 'batch-1', role: 'user', status: 'completed', content: '你好' },
        { id: 'batch-1', role: 'assistant', status: 'completed', content: '收到' },
      ] as unknown as { role: string; content: string; id: string; status: string }[];

      const merged = mergeSyncedChats(
        prev as unknown as Parameters<typeof mergeSyncedChats>[0],
        synced as unknown as Parameters<typeof mergeSyncedChats>[1],
      ) as unknown as { role: string; id: string }[];

      // AIChatDialogue 的 key 复用 prev 的 id → list 增量更新而非全量重建
      expect(merged.map((m) => m.id)).toEqual([prevUserId, 'msg-stream-assistant']);
    });

    it('synced 中新增的语义（无 prev 命中）使用 synced 自身 id', () => {
      const prev = undefined;
      const synced = [
        { id: 'batch-user', role: 'user', status: 'completed', content: 'hi' },
        { id: 'batch-answer', role: 'assistant', status: 'completed', content: 'answer' },
      ] as unknown as Parameters<typeof mergeSyncedChats>[1];
      const merged = mergeSyncedChats(prev, synced) as unknown as { id: string }[];
      expect(merged.map((m) => m.id)).toEqual(['batch-user', 'batch-answer']);
    });

    it('prev 中存在但 synced 中已不存在的消息应被丢弃', () => {
      const prev = [
        { id: 'msg-stream-stale', role: 'assistant', status: 'in_progress', content: '' },
      ] as unknown as Parameters<typeof mergeSyncedChats>[0];
      const synced = [
        { id: 'batch-1', role: 'user', status: 'completed', content: '你好' },
      ] as unknown as Parameters<typeof mergeSyncedChats>[1];
      const merged = mergeSyncedChats(prev, synced) as unknown as { id: string }[];
      expect(merged.map((m) => m.id)).toEqual(['batch-1']);
    });

    it('同一 role+同一文本出现多次时按出现顺序复用 id（重复签名）', () => {
      const prev = [
        { id: 'msg-user-1', role: 'user', status: 'completed', content: '再来一次' },
        { id: 'msg-user-2', role: 'user', status: 'completed', content: '再来一次' },
      ] as unknown as Parameters<typeof mergeSyncedChats>[0];
      const synced = [
        { id: 'batch-a', role: 'user', status: 'completed', content: '再来一次' },
        { id: 'batch-b', role: 'user', status: 'completed', content: '再来一次' },
      ] as unknown as Parameters<typeof mergeSyncedChats>[1];
      const merged = mergeSyncedChats(prev, synced) as unknown as { id: string }[];
      expect(merged.map((m) => m.id)).toEqual(['msg-user-1', 'msg-user-2']);
    });
  });

  describe('withUpsertArtifact', () => {
    it('content 尚无 artifact 内容项时应新建聚合产物项', () => {
      const msg = createAssistantPlaceholder();
      const since = withUpsertArtifact(msg, { path: 'a.html', suffix: 'html', size: '1.0K' });
      const content = since.content as unknown as ArtifactItem[];
      expect(content).toHaveLength(1);
      expect(content[0].type).toBe('artifact');
      expect(content[0].artifacts).toEqual([{ path: 'a.html', suffix: 'html', size: '1.0K' }]);
    });

    it('命中相同 path 时仅更新该条目 size，其余字段保持不变', () => {
      let msg = createAssistantPlaceholder();
      msg = withUpsertArtifact(msg, { path: 'a.html', suffix: 'html', size: '1.0K' });
      // 首次 size 缺省；后续事件带 size → 命中更新 size（suffix 保持首次值）
      msg = withUpsertArtifact(msg, { path: 'a.html', size: '64K' });
      const content = msg.content as unknown as ArtifactItem[];
      expect(content[0].artifacts).toHaveLength(1);
      expect(content[0].artifacts[0]).toEqual({ path: 'a.html', suffix: 'html', size: '64K' });
    });

    it('未命中 path 时追加为新产物条目，既有条目保留', () => {
      let msg = createAssistantPlaceholder();
      msg = withUpsertArtifact(msg, { path: 'a.html', suffix: 'html', size: '1.0K' });
      msg = withUpsertArtifact(msg, { path: 'data.json', suffix: 'json', size: '2B' });
      const content = msg.content as unknown as ArtifactItem[];
      expect(content).toHaveLength(1);
      expect(content[0].artifacts.map((a) => a.path)).toEqual(['a.html', 'data.json']);
    });
  });
});
