// MessageRecord[] → Semi Message[] 适配（按 batch 聚合）。
// 纯函数，无副作用，便于单元测试。
// 决策依据：spec/chat.md（历史消息适配规则）。
import type { Artifact, ContentBlock, MessageRecord, AskUserArgs } from '@/schemas/chat';
import { sortContentItems } from '@/components/f-ai-chat/ag-ui-adapter';

/** 后端 MessageRecord.role 映射到 Semi 前端 role（tool 按 assistant 处理） */
export function adaptRole(role: string): string {
  // 后端 LangChain 习惯用 'human'/'ai'/'system'/'tool'；Semi / ag-ui 用 'user'/'assistant'/'system'
  if (role === 'human' || role === 'user') return 'user';
  // tool 和 assistant 都按 assistant 处理（避免 Semi 找不到 roleConfig 报 avatar 错误）
  if (role === 'ai' || role === 'assistant' || role === 'tool') return 'assistant';
  return role;
}

/** 从 ContentBlock[] 提取纯文本（type=text 的块拼接），供 user 消息的 string content */
export function extractText(blocks: ContentBlock[]): string {
  return blocks
    .filter((b): b is Extract<ContentBlock, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text)
    .join('');
}

/** Semi ContentItem 的宽松类型（Message 含 [x: string]: any 索引签名） */
export type AdaptedContentItem = {
  type: string;
  role?: string;
  content?: Array<{ type: string; text?: string }>;
  call_id?: string;
  name?: string;
  input?: string;
  result?: string;
  /** reasoning 聚合时的轮数标记 */
  count?: number;
  /** artifact（产物）专用：产物条目列表（同 batch 聚合，对齐 tool_call_group；元素 {path,suffix,size}） */
  artifacts?: Artifact[];
  // ── ask_user 专用（ADR-005）──
  /** = tool_use_id = call_id（AskUserMessage.id） */
  id?: string;
  /** 参数（ask_user 的 AskUserArgs 或 tool_call 的 Record<string, unknown>） */
  args?: AskUserArgs | Record<string, unknown>;
  /** 工具调用结果是否为错误 */
  is_error?: boolean;
  // ── tool_call_group 专用 ──
  /** 工具调用组子项 */
  children?: AdaptedContentItem[];
};

/** 适配后的 Semi Message 类型 */
export type AdaptedMessage = {
  id: string;
  role: string;
  content: string | AdaptedContentItem[];
  status: string;
  createdAt: number;
};

/**
 * 安全解析 JSON 字符串为对象（失败返回 undefined）。
 * 用于解析 tool_use.input 可能的 JSON 字符串形式。
 */
function safeParseJson(input?: string): Record<string, unknown> | undefined {
  if (!input) return undefined;
  try {
    return JSON.parse(input) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/**
 * 从 tool_use.input（unknown 类型）解析 AskUserArgs。
 * input 可能是对象（{question, type, options}）或 JSON 字符串。
 * 缺省字段给安全默认值（question='' / type='text'）。
 */
function parseAskUserArgs(input: unknown): AskUserArgs {
  const parsed =
    typeof input === 'string'
      ? safeParseJson(input)
      : (input as Record<string, unknown> | null);
  if (!parsed) return { question: '', type: 'text' };
  return {
    question: typeof parsed.question === 'string' ? parsed.question : '',
    type:
      parsed.type === 'single_select' || parsed.type === 'multi_select'
        ? parsed.type
        : 'text',
    options: Array.isArray(parsed.options)
      ? parsed.options.filter((o): o is string => typeof o === 'string')
      : undefined,
  };
}

/**
 * MessageRecord[] 适配为 FAiChat initialMessages（按 batch 聚合）。
 *
 * 聚合规则：
 * - user 消息 → 独立 Semi Message（content 为 string）
 * - assistant + tool 消息 → 同一 batch 合并为一条 Semi Message（content 为 ContentItem[]），
 *   使每个 batch（= 一次 user_input 轮次）的 AI 头像 / 名字只出现一次
 * - tool_use 块 → 收集到 toolCalls（flush 时聚合为 type:'tool_call_group' ContentItem）
 * - reasoning 块 → 收集到 reasonings（flush 时聚合为一条 type:'reasoning' ContentItem，标注 count 轮数）
 * - tool_result 块 → 跨 batch 匹配全局索引中 call_id 对应的 tool_use，附加 result 字段
 * - text 块 → type:'message' ContentItem
 * - artifact 块 → 收集到 artifacts（flush 时聚合为一个 type:'artifact' ContentItem，携带 artifacts 数组）
 * - content 展示顺序（flush 时排序）：reasoning → tool_call_group → ask_user → message → artifact
 * - system 消息跳过（不展示在对话区）
 */
export function adaptMessages(records: MessageRecord[]): AdaptedMessage[] {
  // ── 先按 created_at 升序稳定排序，再聚合 ──
  // 后端返回顺序不保证与时序一致（实测同 batch 内 assistant 终稿 text 可能排在最前，为 `created_at` 最新的最后一条）。
  // 若不排序，会先按错序 flush 出「AI 先回复 → 用户才问」的割裂展示。
  // 稳定排序（created_at 相同时保持原相对顺序，不影响既有夹具）。
  const ordered = records
    .map((rec, idx) => ({ rec, idx }))
    .sort((a, b) => a.rec.created_at - b.rec.created_at || a.idx - b.idx)
    .map((x) => x.rec);

  const messages: AdaptedMessage[] = [];
  let currentBatch: {
    key: string | number;
    items: AdaptedContentItem[];
    toolCalls: AdaptedContentItem[];
    reasonings: AdaptedContentItem[];
    artifacts: Artifact[];
    createdAt: number;
  } | null = null;

  // ── 跨 batch 索引：tool_use_id → ContentItem（全局，不随 flush 清除）──
  // 解决 ask_user tool_use 在 batch N、用户回答 tool_result 在 batch N+1 的漏配问题
  const toolUseIndex = new Map<string, AdaptedContentItem>();

  const flushBatch = () => {
    if (currentBatch) {
      const allItems = [...currentBatch.items];
      // ── reasoning：同一 batch 聚合为一条，标注轮数（count）──
      if (currentBatch.reasonings.length > 0) {
        allItems.push({
          type: 'reasoning',
          count: currentBatch.reasonings.length,
          content: currentBatch.reasonings.map((r) => {
            // 每轮的 content 为 output_text 数组，提取文本重组为聚合内容
            const texts = (Array.isArray(r.content) ? r.content : [])
              .map((c) => (c && typeof c.text === 'string' ? c.text : ''))
              .join('');
            return { type: 'output_text', text: texts };
          }),
        });
      }
      if (currentBatch.toolCalls.length > 0) {
        allItems.push({
          type: 'tool_call_group',
          children: currentBatch.toolCalls,
        });
      }
      // ── artifact：同一 batch 聚合为一个，携带 artifacts 数组（对齐 tool_call_group 分组展示）──
      if (currentBatch.artifacts.length > 0) {
        allItems.push({
          type: 'artifact',
          artifacts: currentBatch.artifacts,
        });
      }
      if (allItems.length > 0) {
        messages.push({
          id: `batch-${currentBatch.key}`,
          role: 'assistant',
          // 展示顺序统一：reasoning → tool_call_group → ask_user → message → artifact
          content: sortContentItems(allItems),
          status: 'completed',
          createdAt: currentBatch.createdAt,
        });
      }
    }
    currentBatch = null;
  };

  for (const record of ordered) {
    const role = adaptRole(record.role);

    // system 消息不展示
    if (role === 'system') continue;

    if (role === 'user') {
      // 先冲刷待提交的 assistant batch
      flushBatch();
      messages.push({
        id: record.id,
        role: 'user',
        content: extractText(record.content),
        status: 'completed',
        createdAt: record.created_at,
      });
    } else {
      // assistant / tool → 按 batch 聚合到一条 ContentItem[] 消息
      const batchKey = record.batch ?? `nobatch-${record.id}`;
      if (!currentBatch || currentBatch.key !== batchKey) {
        flushBatch();
        currentBatch = { key: batchKey, items: [], toolCalls: [], reasonings: [], artifacts: [], createdAt: record.created_at };
      }

      for (const block of record.content) {
        if (block.type === 'text') {
          currentBatch.items.push({
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: block.text }],
          });
        } else if (block.type === 'reasoning') {
          // ── 推理内容块：收集到 reasonings，flush 时聚合为一条（标注轮数 count）──
          currentBatch.reasonings.push({
            type: 'reasoning',
            content: [{ type: 'output_text', text: block.reasoning }],
          });
        } else if (block.type === 'tool_use') {
          if (block.name === 'ask_user') {
            // ── ask_user：映射为 type:'ask_user' ContentItem（ADR-005 §1）──
            const askUserItem: AdaptedContentItem = {
              type: 'ask_user',
              id: block.id,
              call_id: block.id,
              args: parseAskUserArgs(block.input),
            };
            currentBatch.items.push(askUserItem);
            toolUseIndex.set(block.id, askUserItem);
          } else {
            // ── 普通工具调用：收集到 toolCalls（flush 时聚合为 tool_call_group）──
            const parsedArgs =
              typeof block.input === 'string'
                ? safeParseJson(block.input)
                : (block.input as Record<string, unknown> | null);
            const toolCall: AdaptedContentItem = {
              id: block.id,
              type: 'tool_call',
              name: block.name,
              args: parsedArgs ?? undefined,
            };
            currentBatch.toolCalls.push(toolCall);
            toolUseIndex.set(block.id, toolCall);
          }
        } else if (block.type === 'tool_result') {
          // ── 跨 batch 匹配：查全局索引（不限于当前 batch）──
          const matched = toolUseIndex.get(block.tool_use_id);
          if (matched) {
            matched.result = block.content;
            matched.is_error = block.is_error;
          } else {
            // 孤儿 tool_result（tool_use 在前序 batch 或缺失）：作为独立 tool_call_group 展示
            const orphanGroup: AdaptedContentItem = {
              type: 'tool_call_group',
              children: [{
                id: block.tool_use_id,
                type: 'tool_call',
                name: 'tool_result',
                result: block.content,
                is_error: block.is_error,
              }],
            };
            currentBatch.items.push(orphanGroup);
          }
        } else if (block.type === 'artifact') {
          // ── 产物块：收集到 artifacts（flush 时聚合为一个 type:'artifact' ContentItem，携带完整 {path,suffix,size}）──
          const art: Artifact = { path: block.path };
          if (block.suffix !== undefined) art.suffix = block.suffix;
          if (block.size !== undefined) art.size = block.size;
          currentBatch.artifacts.push(art);
        }
      }
    }
  }

  flushBatch();
  return messages;
}
