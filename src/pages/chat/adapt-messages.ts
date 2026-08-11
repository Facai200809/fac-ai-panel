// MessageRecord[] → Semi Message[] 适配（按 batch 聚合）。
// 纯函数，无副作用，便于单元测试。
// 决策依据：spec/chat.md（历史消息适配规则）。
import type { ContentBlock, MessageRecord } from '@/schemas/chat';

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
 * MessageRecord[] 适配为 FAiChat initialMessages（按 batch 聚合）。
 *
 * 聚合规则：
 * - user 消息 → 独立 Semi Message（content 为 string）
 * - assistant + tool 消息 → 同一 batch 合并为一条 Semi Message（content 为 ContentItem[]），
 *   使每个 batch（= 一次 user_input 轮次）的 AI 头像 / 名字只出现一次
 * - tool_use 块 → type:'custom_tool_call' ContentItem
 * - tool_result 块 → 匹配同 batch 内 call_id 对应的 tool_use，附加 result 字段
 * - text 块 → type:'message' ContentItem
 * - system 消息跳过（不展示在对话区）
 */
export function adaptMessages(records: MessageRecord[]): AdaptedMessage[] {
  const messages: AdaptedMessage[] = [];
  let currentBatch: { key: string | number; items: AdaptedContentItem[]; createdAt: number } | null = null;

  const flushBatch = () => {
    if (currentBatch && currentBatch.items.length > 0) {
      messages.push({
        id: `batch-${currentBatch.key}`,
        role: 'assistant',
        content: currentBatch.items,
        status: 'completed',
        createdAt: currentBatch.createdAt,
      });
    }
    currentBatch = null;
  };

  for (const record of records) {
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
          currentBatch.items.push({
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: block.text }],
          });
        } else if (block.type === 'tool_use') {
          currentBatch.items.push({
            type: 'custom_tool_call',
            call_id: block.id,
            name: block.name,
            input: typeof block.input === 'string' ? block.input : JSON.stringify(block.input),
          });
        } else if (block.type === 'tool_result') {
          // 匹配同 batch 内的 tool_use，附加 result
          const matched = currentBatch.items.find((item) => item.call_id === block.tool_use_id);
          if (matched) {
            matched.result = block.content;
          } else {
            // 孤儿 tool_result（tool_use 在前序 batch 或缺失）：作为独立项展示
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
