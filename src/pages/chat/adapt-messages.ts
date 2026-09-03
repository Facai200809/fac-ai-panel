// MessageRecord[] → Semi Message[] 适配（按 batch 聚合）。
// 纯函数，无副作用，便于单元测试。
// 决策依据：spec/chat.md（历史消息适配规则）。
// selfcheck:ignore-coverage -- 存在专门测试文件 src/test/unit/adapt-messages.test.ts 与
// adapt-messages-cross-batch.test.ts（对聚合/折叠/排序全量覆盖）；覆盖检查陷入启发式无法关联 `@/` 导入，系误报。
import type { Artifact, ContentBlock, MessageRecord, AskUserArgs } from '@/schemas/chat';
import {
  collapseAppendToolCall,
  appendReasoningToContent,
  sortContentItems,
} from '@/components/f-ai-chat/ag-ui-adapter';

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
 * MessageRecord[] 适配为 FAiChat initialMessages（按 batch 聚合 + 自然平铺折叠）。
 *
 * 聚合规则：
 * - user 消息 → 独立 Semi Message（content 为 string）
 * - assistant + tool 消息 → 同一 batch 合并为一条 Semi Message（content 为 ContentItem[]），
 *   使每个 batch（= 一次 user_input 轮次）的 AI 头像 / 名字只出现一次
 * - 同 batch 内的块按原始顺序渐进式平铺（不再全局按类型分桶聚合）；仅当「相邻同族」才折叠为组
 *   - text 块 → type:'message' ContentItem（永不折叠，始终平铺）
 *   - reasoning 块 → 相邻同族折叠为一条 type:'reasoning'（标注 count 轮数）
 *   - tool_use 普通调用 → 相邻同族折叠为 type:'tool_call_group'
 *   - ask_user / 孤儿 tool_result → 独立平铺
 * - tool_result 块 → 跨 batch 匹配全局索引中 call_id 对应的 tool_use，附加 result 字段
 * - artifact 块 → 逐条 type:'artifact' ContentItem；展示顺序中固定排到 content 末尾
 * - content 展示顺序（flush 时）：其余项保持追加顺序（自然平铺）→ artifact 固定末尾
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
    createdAt: number;
  } | null = null;

  // ── 跨 batch 索引：tool_use_id → ContentItem（全局，不随 flush 清除）──
  // 解决 ask_user tool_use 在 batch N、用户回答 tool_result 在 batch N+1 的漏配问题
  const toolUseIndex = new Map<string, AdaptedContentItem>();

  const flushBatch = () => {
    if (currentBatch) {
      if (currentBatch.items.length > 0) {
        messages.push({
          id: `batch-${currentBatch.key}`,
          role: 'assistant',
          // 展示顺序：其余项保持追加顺序（自然平铺）→ artifact 固定末尾
          content: sortContentItems(currentBatch.items),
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
        currentBatch = { key: batchKey, items: [], createdAt: record.created_at };
      }

      for (const block of record.content) {
        if (block.type === 'text') {
          // 文本永不折叠，始终平铺为独立 ContentItem
          currentBatch.items = [
            ...currentBatch.items,
            { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: block.text }] },
          ];
        } else if (block.type === 'reasoning') {
          // ── 推理内容块：相邻同族折叠（首个平铺为单条，连续同族并入组并标注轮数）──
          currentBatch.items = appendReasoningToContent(currentBatch.items, {
            type: 'reasoning',
            content: [{ type: 'output_text', text: block.reasoning }],
          });
        } else if (block.type === 'tool_use') {
          if (block.name === 'ask_user') {
            // ── ask_user：独立平铺为 type:'ask_user' ContentItem（ADR-005 §1）──
            const askUserItem: AdaptedContentItem = {
              type: 'ask_user',
              id: block.id,
              call_id: block.id,
              args: parseAskUserArgs(block.input),
            };
            currentBatch.items = [...currentBatch.items, askUserItem];
            toolUseIndex.set(block.id, askUserItem);
          } else {
            // ── 普通工具调用：相邻同族折叠（首个平铺为单条，相邻第二条升级为组）──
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
            currentBatch.items = collapseAppendToolCall(currentBatch.items, toolCall);
            toolUseIndex.set(block.id, toolCall);
          }
        } else if (block.type === 'tool_result') {
          // ── 跨 batch 匹配：查全局索引（不限于当前 batch）──
          const matched = toolUseIndex.get(block.tool_use_id);
          if (matched) {
            matched.result = block.content;
            matched.is_error = block.is_error;
          } else {
            // 孤儿 tool_result（tool_use 在前序 batch 或缺失）：作为独立 tool_call_group 平铺
            currentBatch.items = [
              ...currentBatch.items,
              {
                type: 'tool_call_group',
                children: [{
                  id: block.tool_use_id,
                  type: 'tool_call',
                  name: 'tool_result',
                  result: block.content,
                  is_error: block.is_error,
                }],
              },
            ];
          }
        } else if (block.type === 'artifact') {
          // ── 产物块：逐条平铺为 type:'artifact' ContentItem（flush 时 sortContentItems 固定置于末尾）──
          const art: Artifact = { path: block.path };
          if (block.suffix !== undefined) art.suffix = block.suffix;
          if (block.size !== undefined) art.size = block.size;
          currentBatch.items = [...currentBatch.items, { type: 'artifact', artifacts: [art] }];
        }
      }
    }
  }

  flushBatch();
  return messages;
}
