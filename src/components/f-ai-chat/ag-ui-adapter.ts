// ag-ui-adapter.ts
// 一组纯函数：将 ag-ui 事件回调参数转换为 Semi AIChatDialogue 可渲染的 Message / ContentItem 结构。
// 无状态、无副作用，便于单测。状态累积由 use-ag-ui-chat hook 负责，本模块只做结构转换。
// 文本/思考内容项携带 messageId（运行时通道注入，供防御式增量模型按 id 查找；历史通道不传）。
import type {
  ContentItem,
  Message as SemiMessage,
} from '@douyinfe/semi-ui/lib/es/aiChatDialogue';
import type { AgentInterrupt } from '@/schemas/agent';
import type { AskUserMessage, ToolCallMessage, ToolCallMessageGroup } from '@/schemas/chat';

// Semi ContentItem = Message.content 为数组时的元素类型。
// 扩展为交叉类型：Semi 原生 ContentItem 不含 id/children/result/is_error 等自定义字段，
// tool_call_group / ask_user / 携带 messageId 的文本思考项一律以扩展类型直接构造（无 as 断言）。
// type?: string 需显式声明——CustomObject 变体仅有索引签名，与 sortContentItems 的
// `{ type?: string }` 弱类型约束做「属性相交」判定时会失败（弱类型检查不认索引签名）。
type SemiContentItem = ContentItem | (ContentItem & {
  type?: string;
  id?: string;
  children?: ToolCallMessage[];
  result?: string;
  is_error?: boolean;
});

// 消息 ID 自增计数器（模块级，组件生命周期内足够；不追求全局唯一）
let messageIdCounter = 0;

// ════════════════════════════════════════════
// 消息工厂
// ════════════════════════════════════════════

/** 生成唯一消息 ID（组件内部使用，不追求全局唯一） */
function generateMessageId(): string {
  messageIdCounter += 1;
  return `msg-${Date.now()}-${messageIdCounter}`;
}

/**
 * 创建助手占位消息（RUN_STARTED 时调用）。
 * status = 'in_progress'，content 初始为空数组。
 */
function createAssistantPlaceholder(): SemiMessage {
  return {
    id: generateMessageId(),
    role: 'assistant',
    status: 'in_progress',
    content: [],
  };
}

/**
 * 创建用户消息（onMessageSend 时调用）。
 * status = 'completed'。
 */
function createUserMessage(text: string): SemiMessage {
  return {
    id: generateMessageId(),
    role: 'user',
    status: 'completed',
    content: text,
  };
}

// ════════════════════════════════════════════
// ContentItem 生成函数
// ════════════════════════════════════════════

/**
 * 文本消息：将累积的 textBuffer 包装为 Semi OutputMessage。
 * 由 TEXT_MESSAGE_CONTENT（增量）或 TEXT_MESSAGE_END（收尾）调用。
 * messageId：运行时流式通道注入（防御机制查找键）；历史通道不传。
 */
function buildTextContentItem(textBuffer: string, messageId?: string): SemiContentItem {
  return {
    ...(messageId ? { id: messageId } : {}), // id 为运行时查找键（宽松处理，同 ask_user）
    type: 'message',
    role: 'assistant',
    content: [{ type: 'output_text', text: textBuffer }],
  };
}

/**
 * 思考块：将累积的 reasoningBuffer 包装为 Semi Reasoning。
 * 由 REASONING_MESSAGE_CONTENT（增量）或 REASONING_MESSAGE_END（收尾）调用。
 * messageId：运行时流式通道注入（防御机制查找键）；历史通道不传。
 */
function buildReasoningContentItem(reasoningBuffer: string, messageId?: string): SemiContentItem {
  return {
    ...(messageId ? { id: messageId } : {}), // id 为运行时查找键（宽松处理，同 ask_user）
    type: 'reasoning',
    content: [{ type: 'output_text', text: reasoningBuffer }],
  };
}

/**
 * 工具调用：将 toolCall 追加到助手消息 content 中的最后一个 tool_call_group（无则新建）。
 * 由 TOOL_CALL_END 调用（完整参数已由 ChatAgent 累积，见 services/chat-agent.ts）。
 * 按 toolCallId 幂等：children 中已存在同 id 时仅更新 name/args，不重复追加
 * （重连 / 重复 TOOL_CALL_END 事件防重复渲染，ADR-006 补充决策）。
 */
function appendToolCallToGroup(
  message: SemiMessage,
  toolCallId: string,
  toolCallName: string,
  args: Record<string, unknown>,
): SemiMessage {
  const newToolCall: ToolCallMessage = {
    id: toolCallId,
    type: 'tool_call',
    name: toolCallName,
    args,
  };
  const prevContent = Array.isArray(message.content) ? message.content : [];
  // 从尾部查找最后一个 tool_call_group
  let groupIndex = -1;
  for (let i = prevContent.length - 1; i >= 0; i -= 1) {
    if (prevContent[i]?.type === 'tool_call_group') {
      groupIndex = i;
      break;
    }
  }
  if (groupIndex === -1) {
    // 无已有 group → 新建
    const groupItem: ToolCallMessageGroup = {
      type: 'tool_call_group',
      children: [newToolCall],
    };
    return { ...message, content: [...prevContent, groupItem] };
  }
  // 已有 group：按 toolCallId 去重（防重连重复追加）
  const nextContent = prevContent.slice();
  const group = nextContent[groupIndex] as SemiContentItem & { type: 'tool_call_group'; children: ToolCallMessage[] };
  const existingIndex = group.children.findIndex((tc) => tc.id === toolCallId);
  const nextChildren =
    existingIndex === -1
      ? [...group.children, newToolCall]
      : group.children.map((tc, i) => (i === existingIndex ? newToolCall : tc));
  nextContent[groupIndex] = { ...group, children: nextChildren };
  return { ...message, content: nextContent };
}

/**
 * 工具调用结果：在 tool_call_group.children 中匹配 toolCallId 并回填 result + is_error。
 * 由 TOOL_CALL_RESULT 调用。
 */
function withToolCallResultInGroup(
  message: SemiMessage,
  toolCallId: string,
  result: string,
  isError: boolean,
): SemiMessage {
  if (!Array.isArray(message.content)) return message;
  const content = message.content as SemiContentItem[];
  const nextContent = content.map((item) => {
    if (item.type === 'tool_call_group' && 'children' in item) {
      const group = item as SemiContentItem & { type: 'tool_call_group'; children: ToolCallMessage[] };
      const nextChildren = group.children.map((tc) =>
        tc.id === toolCallId ? { ...tc, result, is_error: isError } : tc,
      );
      return { ...group, children: nextChildren };
    }
    return item;
  });
  return { ...message, content: nextContent };
}

// ════════════════════════════════════════════
// ContentItem 展示顺序（reasoning → tool_call_group → ask_user → message）
// ════════════════════════════════════════════

/** ContentItem 展示顺序权重（小者在前），未登记类型排最后 */
const CONTENT_ITEM_ORDER: Record<string, number> = {
  reasoning: 0,
  tool_call_group: 1,
  ask_user: 2,
  message: 3,
};

/**
 * 按展示顺序稳定排序助手消息 content：
 * reasoning（思考）→ tool_call_group（工具调用）→ ask_user（问答卡片）→ message（文本）。
 * 同类型项保持原有相对顺序。历史适配与运行时流式两条通道共用。
 * 约束为 type 可选：Semi ContentItem 联合中 InputMessage 的 type 为 string | undefined。
 */
function sortContentItems<T extends { type?: string }>(content: T[]): T[] {
  return content
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const oa = CONTENT_ITEM_ORDER[a.item.type ?? ''] ?? Number.MAX_SAFE_INTEGER;
      const ob = CONTENT_ITEM_ORDER[b.item.type ?? ''] ?? Number.MAX_SAFE_INTEGER;
      return oa !== ob ? oa - ob : a.index - b.index;
    })
    .map(({ item }) => item);
}

/** 对助手消息 content 应用展示排序（content 非数组时原样返回）。 */
function withSortedContent(message: SemiMessage): SemiMessage {
  if (!Array.isArray(message.content)) return message;
  return { ...message, content: sortContentItems(message.content as SemiContentItem[]) };
}

// ════════════════════════════════════════════
// 消息更新辅助
// ════════════════════════════════════════════

/**
 * 向指定助手消息的 content 追加一个 ContentItem。
 * 返回新消息对象（不可变更新）。
 */
function appendContentItem(
  message: SemiMessage,
  item: SemiContentItem,
): SemiMessage {
  const prevContent = Array.isArray(message.content) ? message.content : [];
  return { ...message, content: [...prevContent, item] };
}

/**
 * 替换指定助手消息 content 中的最后一个特定 type 的 item。
 * 用于文本/思考的增量更新（替换旧 buffer 版本为新 buffer 版本）。
 * 若未找到匹配 type，则追加新 item。
 */
function replaceLastContentItemOfType(
  message: SemiMessage,
  type: string,
  newItem: SemiContentItem,
): SemiMessage {
  if (!Array.isArray(message.content)) {
    return { ...message, content: [newItem] };
  }
  const content = message.content as SemiContentItem[];
  // 从尾部找 type 匹配项
  let replaceIndex = -1;
  for (let i = content.length - 1; i >= 0; i -= 1) {
    if (content[i]?.type === type) {
      replaceIndex = i;
      break;
    }
  }
  if (replaceIndex === -1) {
    // 未找到匹配项，追加
    return { ...message, content: [...content, newItem] };
  }
  const nextContent = content.slice();
  nextContent[replaceIndex] = newItem;
  return { ...message, content: nextContent };
}

/** 更新消息 status。 */
function withStatus(message: SemiMessage, status: string): SemiMessage {
  return { ...message, status };
}

// ════════════════════════════════════════════
// 防御式增量模型查找原语（ADR-006 补充决策：孤儿 delta/end 静默丢弃）
// ════════════════════════════════════════════

/**
 * 在 chats 列表中查找「content 含指定 messageId 内容项」的助手消息。
 * 找不到返回 undefined → 调用方静默丢弃（孤儿 delta/end，未收到过对应 start）。
 */
function findMessageWithContentItem(
  chats: SemiMessage[],
  messageId: string,
): SemiMessage | undefined {
  return chats.find((m) =>
    Array.isArray(m.content) &&
    (m.content as SemiContentItem[]).some((item) => item?.id === messageId),
  );
}

/**
 * 在助手消息 content 中按 messageId 替换内容项（文本/思考增量更新）。
 * 未找到则追加新项（STARTED 幂等兜底）；随后经 withSortedContent 保持展示顺序。
 */
function replaceContentItemById(
  message: SemiMessage,
  messageId: string,
  newItem: SemiContentItem,
): SemiMessage {
  const content = Array.isArray(message.content) ? (message.content as SemiContentItem[]) : [];
  const idx = content.findIndex((item) => item?.id === messageId);
  if (idx === -1) return { ...message, content: [...content, newItem] }; // 兜底追加
  const next = content.slice();
  next[idx] = newItem;
  return { ...message, content: next };
}

// ════════════════════════════════════════════
// ask_user 中断映射（ADR-005）
// ════════════════════════════════════════════

/**
 * 将 RUN_FINISHED.outcome.interrupts[] 的单个 interrupt 映射为 AskUserMessage。
 * 通道二（运行时）专用——不带 result（后续 TOOL_CALL_RESULT 事件回填）。
 * metadata 是后端透传的 tool_use 完整参数，逐字段 typeof 守卫提取，避免不安全断言。
 */
function interruptToAskUserMessage(interrupt: AgentInterrupt): AskUserMessage {
  const meta = interrupt.metadata;
  return {
    id: interrupt.id,
    type: 'ask_user',
    args: {
      question: typeof meta?.question === 'string' ? meta.question : (interrupt.message ?? ''),
      // type 只接受合法枚举值，其余情况不传（消费方按 text 处理）
      ...(meta?.type === 'single_select' || meta?.type === 'multi_select'
        ? { type: meta.type }
        : {}),
      // options 逐元素收窄为 string[]（meta 经 Array.isArray(meta?.options) 守卫后非空）
      ...(Array.isArray(meta?.options)
        ? { options: meta!.options.filter((o: unknown): o is string => typeof o === 'string') }
        : {}),
    },
  };
}

/**
 * 类型守卫：判断 interrupt 是否为 ask_user 类型（reason=input_required）。
 * reason=tool_call 是 Hook Suspend（本批不处理）。
 */
function isAskUserInterrupt(interrupt: AgentInterrupt): boolean {
  return interrupt.reason === 'input_required';
}

// ════════════════════════════════════════════
// 导出
// ════════════════════════════════════════════

export {
  generateMessageId,
  createAssistantPlaceholder,
  createUserMessage,
  buildTextContentItem,
  appendToolCallToGroup,
  withToolCallResultInGroup,
  buildReasoningContentItem,
  appendContentItem,
  replaceLastContentItemOfType,
  withStatus,
  sortContentItems,
  withSortedContent,
  findMessageWithContentItem,
  replaceContentItemById,
  interruptToAskUserMessage,
  isAskUserInterrupt,
};

// 类型导出（供 hook 使用）
export type { SemiMessage, SemiContentItem };
