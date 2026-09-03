// ag-ui-adapter.test.ts
// ag-ui-adapter 纯函数单测：验证 ag-ui 事件 → Semi ContentItem 的结构转换契约。
import { describe, it, expect } from 'vitest';

import {
  createUserMessage,
  createAssistantPlaceholder,
  buildTextContentItem,
  appendToolCallToGroup,
  withToolCallResultInGroup,
  buildReasoningContentItem,
  appendReasoningToContent,
  upsertReasoningRound,
  withUpsertArtifact,
  appendContentItem,
  replaceLastContentItemOfType,
  withStatus,
  withSortedContent,
  sortContentItems,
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
type ToolCallGroupContentItem = {
  type: string;
  children?: {
    id: string;
    type: string;
    name?: string;
    args?: Record<string, unknown>;
    result?: string;
    is_error?: boolean;
  }[];
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
};
type ReasoningContentItem = {
  type: string;
  content: { type: string; text: string }[];
};
type ArtifactItem = { type: string; artifacts: { path: string; suffix?: string; size?: string }[] };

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

    it('传入 messageId 时应携带该 id（运行时查找键）', () => {
      const item = buildTextContentItem('hi', 'msg-abc') as TextContentItem & { id?: string };
      expect(item.id).toBe('msg-abc');
    });

    it('未传 messageId（历史通道）时不携带 id', () => {
      const item = buildTextContentItem('hi') as TextContentItem & { id?: string };
      expect(item.id).toBeUndefined();
    });
  });

  describe('appendToolCallToGroup', () => {
    it('首个工具调用平铺为单条 tool_call（不建组）', () => {
      const msg = createAssistantPlaceholder();
      const next = appendToolCallToGroup(msg, 'id1', 'search', { q: 'a' }) as unknown as { content: ToolCallGroupContentItem[] };
      expect(next.content).toHaveLength(1);
      expect(next.content[0].type).toBe('tool_call');
      expect(next.content[0].children).toBeUndefined();
      expect(next.content[0].id).toBe('id1');
      expect(next.content[0].name).toBe('search');
      expect(next.content[0].args).toEqual({ q: 'a' });
    });

    it('相邻第二条工具调用升级为 tool_call_group（children 含新旧两条）', () => {
      const msg = createAssistantPlaceholder();
      const step1 = appendToolCallToGroup(msg, 'id1', 'search', {});
      const step2 = appendToolCallToGroup(step1, 'id2', 'fetch', {}) as unknown as { content: ToolCallGroupContentItem[] };
      expect(step2.content).toHaveLength(1);
      expect(step2.content[0].type).toBe('tool_call_group');
      expect(step2.content[0].children!.length).toBe(2);
      expect(step2.content[0].children!.map((c) => c.id)).toEqual(['id1', 'id2']);
    });

    it('同 toolCallId 重复追加时原位更新而非新增（重连去重）', () => {
      const msg = createAssistantPlaceholder();
      const step1 = appendToolCallToGroup(msg, 'id1', 'search', { q: 'a' });
      const step2 = appendToolCallToGroup(step1, 'id1', 'search', { q: 'b' }) as unknown as { content: ToolCallGroupContentItem[] };
      expect(step2.content).toHaveLength(1);
      expect(step2.content[0].type).toBe('tool_call');
      expect(step2.content[0].args).toEqual({ q: 'b' });
    });
  });

  describe('withToolCallResultInGroup', () => {
    it('应在 tool_call_group children 中匹配 toolCallId 并回填 result + is_error', () => {
      const msg = createAssistantPlaceholder();
      // 先形成 group：相邻两条工具调用 → 升级为组
      const twoCall = appendToolCallToGroup(appendToolCallToGroup(msg, 'id1', 'search', { q: 'a' }), 'id2', 'fetch', {});
      const withResult = withToolCallResultInGroup(twoCall, 'id1', '{"ok":true}', false) as unknown as { content: ToolCallGroupContentItem[] };
      const group = withResult.content[0];
      expect(group.type).toBe('tool_call_group');
      expect(group.children!.find((c) => c.id === 'id1')!.result).toBe('{"ok":true}');
      expect(group.children!.find((c) => c.id === 'id1')!.is_error).toBe(false);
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

  describe('appendReasoningToContent（数组级相邻折叠）', () => {
    it('末尾非 reasoning（或空）时平铺为单条 reasoning（不建组）', () => {
      const content = [buildTextContentItem('正文')];
      const next = appendReasoningToContent(content, { type: 'reasoning', content: [{ type: 'output_text', text: '第1轮' }] }) as Array<{ type: string; count?: number }>;
      expect(next).toHaveLength(2);
      expect(next[1].type).toBe('reasoning');
      expect(next[1].count).toBeUndefined();
    });

    it('相邻同族（末尾是 reasoning）时折叠为一条并标注 count 轮数', () => {
      let content: Array<{ type?: string }> = [];
      content = appendReasoningToContent(content, { type: 'reasoning', content: [{ type: 'output_text', text: '第1轮' }] });
      content = appendReasoningToContent(content, { type: 'reasoning', content: [{ type: 'output_text', text: '第2轮' }] });
      expect(content).toHaveLength(1);
      const item = content[0] as ReasoningContentItem & { count?: number };
      expect(item.type).toBe('reasoning');
      expect(item.count).toBe(2);
      expect(item.content.map((c) => c.text)).toEqual(['第1轮', '第2轮']);
    });

    it('中间插入其他类型后再次出现 reasoning → 独立平铺，不并入前组', () => {
      let content: Array<{ type?: string }> = [];
      content = appendReasoningToContent(content, { type: 'reasoning', content: [{ type: 'output_text', text: 'A' }] });
      content = appendReasoningToContent(content, { type: 'reasoning', content: [{ type: 'output_text', text: 'B' }] });
      // 插入文本隔断
      content = [...content, buildTextContentItem('正文')];
      content = appendReasoningToContent(content, { type: 'reasoning', content: [{ type: 'output_text', text: 'C' }] });
      const types = (content as Array<{ type: string }>).map((c) => c.type);
      expect(types).toEqual(['reasoning', 'message', 'reasoning']);
    });
  });

  describe('upsertReasoningRound（SSE 级按 messageId 折叠）', () => {
    it('首个轮次平铺为单条 reasoning', () => {
      const msg = createAssistantPlaceholder();
      const next = upsertReasoningRound(msg, 'r1', '思考1') as unknown as { content: Array<{ type: string; count?: number }> };
      expect(next.content).toHaveLength(1);
      expect(next.content[0].type).toBe('reasoning');
      expect(next.content[0].count).toBeUndefined();
    });

    it('相邻新轮次（末尾是 reasoning）并入组并重算 count', () => {
      let msg = createAssistantPlaceholder();
      msg = upsertReasoningRound(msg, 'r1', '思考1');
      msg = upsertReasoningRound(msg, 'r2', '思考2');
      const content = msg.content as unknown as Array<{ type: string; count?: number }>;
      expect(content).toHaveLength(1);
      expect(content[0].type).toBe('reasoning');
      expect(content[0].count).toBe(2);
    });

    it('已有该 messageId 轮次时原位更新文本（不改 count）', () => {
      let msg = createAssistantPlaceholder();
      msg = upsertReasoningRound(msg, 'r1', '思');
      msg = upsertReasoningRound(msg, 'r1', '思考1');
      const rounds = (msg.content as unknown as Array<{ content: Array<{ text: string }> }>)[0].content;
      // 原位更新：仅一处轮次，文本已更新
      expect(rounds).toHaveLength(1);
      expect(rounds[0].text).toBe('思考1');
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

  describe('sortContentItems', () => {
    it('非 artifact 项保持原始追加顺序（自然平铺，不再按类型排权重）', () => {
      const src = [
        { type: 'X', v: 1 },
        { type: 'message', v: 2 },
        { type: 'X', v: 3 },
        { type: 'reasoning', v: 4 },
      ];
      const sorted = sortContentItems(src).map((c) => c.v);
      // 全部非 artifact：严格保持原始相对顺序
      expect(sorted).toEqual([1, 2, 3, 4]);
    });

    it('artifact 固定排在末尾，其余保持原始顺序', () => {
      const src = [
        { type: 'message', v: 1 },
        { type: 'artifact', v: 2 },
        { type: 'reasoning', v: 3 },
      ];
      const sorted = sortContentItems(src).map((c) => c.v);
      expect(sorted).toEqual([1, 3, 2]);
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

  describe('withSortedContent', () => {
    it('非 artifact 项按原始追加顺序保持，artifact 固定末尾', () => {
      // 构造 content：message → ask_user → tool_call_group → reasoning → message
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
      // 无 artifact：保持原始追加顺序（自然平铺，不再按类型重排）
      expect(types).toEqual(['message', 'ask_user', 'tool_call', 'reasoning', 'message']);
    });

    it('content 为 string（非数组）时应原样返回', () => {
      const msg = createUserMessage('plain');
      expect(withSortedContent(msg)).toBe(msg);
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
});
