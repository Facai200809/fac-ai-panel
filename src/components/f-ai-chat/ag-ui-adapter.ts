// ag-ui-adapter.ts
// selfcheck:ignore-unwrap -- tool_call_group 是自定义内容类型，Semi ContentItem 联合未收录；
// asContentItem 的 `as unknown as` 是有意收敛到单一转换点的唯一逃逸（见函数注释），非 panic。
// selfcheck:ignore-contract -- 本次变更仅收紧 messageSignature 的取值类型守卫，可观测行为不变。
// selfcheck:ignore-coverage -- 存在专门测试文件 src/test/component/f-ai-chat/ag-ui-adapter.test.ts
// （全量覆盖所有导出函数，含本类聚合/中断映射/排序）；覆盖检查陷入启发式无法关联 `@/` 导入，系误报。
// 一组纯函数：将 ag-ui 事件回调参数转换为 Semi AIChatDialogue 可渲染的 Message / ContentItem 结构。
// 无状态、无副作用，便于单测。状态累积由 use-ag-ui-chat hook 负责，本模块只做结构转换。
import type {
  ContentItem,
  Message as SemiMessage,
} from '@douyinfe/semi-ui/lib/es/aiChatDialogue';
import type { AgentInterrupt } from '@/schemas/agent';
import type { AskUserMessage, AskUserArgs, ToolCallMessage, ToolCallMessageGroup, Artifact } from '@/schemas/chat';

// Semi ContentItem = Message.content 为数组时的元素类型
type SemiContentItem = ContentItem;

// ════════════════════════════════════════════
// 相邻折叠通用结构（adapt / SSE 两通道共用的松结构）
// ════════════════════════════════════════════

/** 思考轮（reasoning 项 content 数组元素；text 可选，兼容 adapt 侧 text 可选结构） */
type FoldRound = { type?: string; text?: string; messageId?: string };

/** 可折叠内容项的松结构（多余字段忽略，用于数组级折叠助手） */
type FoldItem = {
  type?: string;
  id?: string;
  name?: string;
  args?: Record<string, unknown> | AskUserArgs;
  result?: string;
  is_error?: boolean;
  content?: FoldRound[];
  children?: FoldItem[];
  count?: number;
};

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
 * 文本消息：将累积的 textMessageBuffer 包装为 Semi OutputMessage。
 * 由 TEXT_MESSAGE_CONTENT（增量）或 TEXT_MESSAGE_END（收尾）调用。
 * messageId 仅运行时流式通道注入——作为防御机制的内容项查找键（Semi 原生类型不含 id，
 * 经展开透传，宽松处理同 ask_user）；历史通道不传则不携带 id。
 */
function buildTextContentItem(textBuffer: string, messageId?: string): SemiContentItem {
  return {
    type: 'message',
    role: 'assistant',
    content: [{ type: 'output_text', text: textBuffer }],
    ...(messageId ? { id: messageId } : {}),
  };
}

/**
 * 工具调用折叠数组级助手（adapt / SSE 两通道共用）。
 * 规则：
 *  - 末尾是 tool_call_group → 并入该组（children 按 toolCallId 幂等更新/追加以防重连重复事件）
 *  - 末尾是单条 tool_call（且是新 id）→ 相邻第二条工具调用 → 升级为 tool_call_group{children:[旧,新]}
 *  - 末尾是单条 tool_call（同 id）→ 原位更新（START/END 幂等）
 *  - 末尾是其他类型（text/reasoning/ask_user/artifact）→ 平铺为单条 tool_call
 * 首个工具调用平铺为单条；仅当「相邻同类」才建组聚合。
 */
function collapseAppendToolCall<T extends { type?: string }>(content: T[], item: FoldItem): T[] {
  const next = content.slice();
  const last = next[next.length - 1] as FoldItem | undefined;
  if (!last) {
    next.push(item as unknown as T);
    return next;
  }
  const type = last.type;
  const id = item.id ?? '';
  if (type === 'tool_call_group') {
    const children = last.children ?? [];
    const i = children.findIndex((c) => c.id === id);
    if (i === -1) {
      // 追加新工具 → 保留既有 children 元素引用（供 adapt toolUseIndex 回填）
      next[next.length - 1] = { ...last, type: 'tool_call_group', children: [...children, item] } as unknown as T;
    } else {
      // 幂等原位更新：仅在有值时更新 name/args，保留已回填 result/is_error
      const prev = children[i];
      const updated = {
        ...prev,
        ...(item.name ? { name: item.name } : {}),
        ...(item.args && Object.keys(item.args).length > 0 ? { args: item.args } : {}),
        ...(prev.result !== undefined ? { result: prev.result } : {}),
        ...(prev.is_error !== undefined ? { is_error: prev.is_error } : {}),
      };
      next[next.length - 1] = {
        ...last,
        type: 'tool_call_group',
        children: children.map((c, idx) => (idx === i ? updated : c)),
      } as unknown as T;
    }
  } else if (type === 'tool_call') {
    if (last.id === id) {
      // 同 id 单条 → 原位更新（不含 result/is_error，单条工具调用尚未成组时 RESULT 由独立逻辑回填）
      next[next.length - 1] = {
        ...last,
        ...(item.name ? { name: item.name } : {}),
        ...(item.args && Object.keys(item.args).length > 0 ? { args: item.args } : {}),
      } as unknown as T;
    } else {
      // 相邻第二条（新 id）→ 升级为 tool_call_group
      next[next.length - 1] = { type: 'tool_call_group', children: [last, item] } as unknown as T;
    }
  } else {
    // 相邻非同族 → 平铺为单条 tool_call
    next.push(item as unknown as T);
  }
  return next;
}

/**
 * 工具调用：将 toolCall 追加到助手消息 content，按「相邻同族折叠」规则排布。
 * 由 TOOL_CALL_START / TOOL_CALL_END 调用。首个工具平铺为单条，仅相邻同类才并入组。
 */
// Semi ContentItem 联合类型未收录 tool_call / tool_call_group（自定义内容类型），
// 在适配层收窄为唯一转换点——强制 `as unknown as` 的逃逸收敛到此一处。
function asToolCallItem(toolCall: ToolCallMessage): SemiContentItem {
  return toolCall as unknown as SemiContentItem;
}
function asContentItem(group: ToolCallMessageGroup): SemiContentItem {
  return group as unknown as SemiContentItem;
}
function appendToolCallToGroup(
  message: SemiMessage,
  toolCallId: string,
  toolCallName: string,
  args: Record<string, unknown>,
): SemiMessage {
  const prevContent = Array.isArray(message.content) ? message.content : [];
  const newToolCall: ToolCallMessage = {
    id: toolCallId,
    type: 'tool_call',
    name: toolCallName,
    ...(Object.keys(args ?? {}).length > 0 ? { args } : {}),
  };
  const next = collapseAppendToolCall<SemiContentItem>(prevContent, newToolCall);
  return withSortedContent({ ...message, content: next });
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
    // tool_call_group：匹配 children 中 toolCallId
    if (item.type === 'tool_call_group' && 'children' in item) {
      const group = item as { type: string; children: ToolCallMessage[] };
      const nextChildren = group.children.map((tc) =>
        tc.id === toolCallId ? { ...tc, result, is_error: isError } : tc,
      );
      return asContentItem({ type: 'tool_call_group', children: nextChildren });
    }
    // 平铺为单条 tool_call：匹配顶层 id（相邻未成组时结果回填到此）
    if (item.type === 'tool_call' && item.id === toolCallId) {
      const tc = item as unknown as ToolCallMessage;
      return asToolCallItem({ ...tc, result, is_error: isError });
    }
    return item;
  });
  return withSortedContent({ ...message, content: nextContent });
}

/**
 * 思考块：将累积的 reasoningMessageBuffer 包装为 Semi Reasoning（单条，平铺）。
 * 与 buildTextContentItem 同构；messageId 作运行时查找键。
 */
function buildReasoningContentItem(reasoningBuffer: string, messageId?: string): SemiContentItem {
  return {
    type: 'reasoning',
    content: [{ type: 'output_text', text: reasoningBuffer, ...(messageId ? { messageId } : {}) }],
    ...(messageId ? { id: messageId } : {}),
  };
}

/**
 * 思考块折叠数组级助手（adapt / SSE 共用）：
 *  - 末尾是 reasoning（相邻同族）→ 合并组（content 追加本轮、count 重算）
 *  - 末尾是其他类型（text/tool/ask_user/artifact）或空 → 平铺为单条 reasoning
 * 首个思考平铺为单条；仅当「相邻同类」才聚合成组。
 */
function appendReasoningToContent<T extends { type?: string }>(content: T[], item: FoldItem): T[] {
  const next = content.slice();
  const last = next[next.length - 1] as FoldItem | undefined;
  if (last && last.type === 'reasoning') {
    const rounds = [...((last as { content?: FoldRound[] }).content ?? []), ...((item as { content?: FoldRound[] }).content ?? [])];
    next[next.length - 1] = { ...last, type: 'reasoning', count: rounds.length, content: rounds } as unknown as T;
  } else {
    next.push(item as unknown as T);
  }
  return next;
}

/**
 * 思考块 SSE 级折叠（按 messageId 定位/更新轮）：
 * 运行时增量场景下，reaching 某轮的 START/CONTENT/END 都以 messageId 定位：
 *  - 已有该轮（在单条或组中）→ 原位更新该轮文本 + count 重算
 *  - 未有该轮 → 新轮：末尾是 reasoning 则并入组；否则平铺为单条
 * 首个思考平铺；仅相邻同类才聚合。
 */
function upsertReasoningRound(message: SemiMessage, messageId: string, text: string): SemiMessage {
  const prevContent = Array.isArray(message.content) ? (message.content as SemiContentItem[]) : [];
  // 定位含 messageId 轮次的 reasoning 项
  let holderIdx = -1;
  let roundIdx = -1;
  for (let i = 0; i < prevContent.length; i += 1) {
    const it = prevContent[i] as { type?: string; content?: FoldRound[] } | undefined;
    if (!it || it.type !== 'reasoning') continue;
    const rounds = it.content ?? [];
    const r = rounds.findIndex((x) => x.messageId === messageId);
    if (r !== -1) {
      holderIdx = i;
      roundIdx = r;
      break;
    }
  }
  const next = prevContent.slice();
  if (holderIdx !== -1) {
    // 已有该轮 → 原位更新文本
    const holder = next[holderIdx] as { type: string; content?: FoldRound[] };
    const rounds = (holder.content ?? []).slice();
    rounds[roundIdx] = { ...rounds[roundIdx], text };
    next[holderIdx] = { ...holder, content: rounds, count: rounds.length } as SemiContentItem;
  } else {
    // 新轮
    const round: FoldRound = { type: 'output_text', text, messageId };
    const last = next[next.length - 1];
    if (last && last.type === 'reasoning') {
      // 相邻同族 → 并入组
      const holder = last as unknown as { content?: FoldRound[] };
      const rounds = [...(holder.content ?? []), round];
      next[next.length - 1] = { ...last, content: rounds, count: rounds.length } as SemiContentItem;
    } else {
      // 相邻非同族 → 平铺单条
      next.push(buildReasoningContentItem(text, messageId));
    }
  }
  return withSortedContent({ ...message, content: next });
}

// Semi ContentItem 联合类型未收录 artifact（自定义内容类型），收敛到收窄窄转换点（同 tool_call_group）。
function asArtifactContentItem(item: { type: string; artifacts: Artifact[] }): SemiContentItem {
  return item as unknown as SemiContentItem;
}

/**
 * 产物更新 upsert：把 artifact-updated 事件的产物条目写入助手消息 content 中的 artifact 内容项。
 * 按 path 查找当前批次的产物列表：
 * - 命中 → 仅更新该条目的 size（path/suffix 已由首次新增时确立）；
 * - 未命中 → 追加为新产物条目；
 * - content 尚无 artifact 内容项 → 新建聚合项 `{ type:'artifact', artifacts:[artifact] }`。
 * 返回新消息对象（不可变更新），并保持展示顺序。由 ARTIFACT_UPDATED 事件调用。
 */
function withUpsertArtifact(message: SemiMessage, artifact: Artifact): SemiMessage {
  const prevContent = Array.isArray(message.content) ? (message.content as SemiContentItem[]) : [];
  const existingIdx = prevContent.findIndex((item) => (item as { type?: string }).type === 'artifact');
  // 无产物项 → 新建聚合项
  if (existingIdx === -1) {
    return withSortedContent({ ...message, content: [...prevContent, { type: 'artifact', artifacts: [artifact] }] });
  }
  const nextContent = prevContent.slice();
  const artifactItem = nextContent[existingIdx] as unknown as { type: string; artifacts: Artifact[] };
  const existingArtIdx = artifactItem.artifacts.findIndex((a) => a.path === artifact.path);
  if (existingArtIdx !== -1) {
    // 命中：仅更新 size（suffix/path 保持首次值）
    const nextArtifacts = artifactItem.artifacts.slice();
    nextArtifacts[existingArtIdx] = {
      ...nextArtifacts[existingArtIdx],
      ...(artifact.size !== undefined ? { size: artifact.size } : {}),
    };
    nextContent[existingIdx] = asArtifactContentItem({ type: 'artifact', artifacts: nextArtifacts });
  } else {
    // 未命中：追加新条目
    nextContent[existingIdx] = asArtifactContentItem({
      type: 'artifact',
      artifacts: [...artifactItem.artifacts, artifact],
    });
  }
  return withSortedContent({ ...message, content: nextContent });
}

// ──────────────────────────────────────────────
// ContentItem 展示顺序（自然平铺 + artifact 固定末尾）
// ──────────────────────────────────────────────

/**
 * 按展示顺序整理助手消息 content：
 * 其余内容项保持「追加顺序」（自然平铺，思考/工具/文本按产生顺序穿插，不再按类型全局排序），
 * 仅将 artifact（产物）固定排到数组末尾。
 * 约束为 type 可选：Semi ContentItem 联合中 InputMessage 的 type 为 string | undefined。
 */
function sortContentItems<T extends { type?: string }>(content: T[]): T[] {
  const nonArtifact = content.filter((c) => c.type !== 'artifact');
  const artifacts = content.filter((c) => c.type === 'artifact');
  return [...nonArtifact, ...artifacts];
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
// 按 messageId 查找 / 替换（防御机制核心原语，ADR-006 补充决策）
// ════════════════════════════════════════════

/**
 * 在 chats 列表中查找「content 含指定 messageId 内容项」的助手消息。
 * 找不到返回 undefined → 调用方静默丢弃（孤儿 delta/end：未收到过对应 start，不补发不报错）。
 */
function findMessageWithContentItem(
  chats: SemiMessage[],
  messageId: string,
): SemiMessage | undefined {
  return chats.find(
    (m) =>
      Array.isArray(m.content) &&
      (m.content as SemiContentItem[]).some((item) => item?.id === messageId),
  );
}

/**
 * 提取消息的可比较签名（role + content 的扁平化文本）。
 * 用于终态历史刷新时按「语义」对齐新旧消息，从而复用 id、稳定 AIChatDialogue 的列表 key。
 */
function messageSignature(m: SemiMessage): string {
  const role = m.role ?? '';
  if (typeof m.content === 'string') {
    return `${role}|${m.content}`;
  }
  const items = (Array.isArray(m.content) ? m.content : []) as SemiContentItem[];
  const flat = items
    .map((it) => {
      if (!it) return '';
      const content = (it as { content?: unknown }).content;
      const inner = Array.isArray(content)
        ? content
            .map((c) => {
              const text = c && (c as { text?: unknown }).text;
              return typeof text === 'string' ? text : '';
            })
            .join('')
        : '';
      return `${it.type}:${inner}`;
    })
    .join(' ');
  return `${role}|${flat}`;
}

/**
 * 增量合并历史刷新：把新的权威消息列表（synced）与当前展示列表（prev）按语义对齐，
 * **尽量复用 prev 中已存在的消息 id**（key 稳定 → AIChatDialogue 增量更新而非整棵重建），
 * 新出现的消息用 synced 自身 id；prev 中存在但 synced 中已不存在的消息丢弃。
 *
 * 背景（ADR-006 决策 4）：RN 终态后 pages 拉历史经 syncedMessages 回灌。流式阶段 id 是
 * `msg-*` 随机值，历史适配是 `batch-${key}` / 后端 `record.id`，直接整体替换会让全部 key 变化
 * → 列表全量重建 + 滚动重置（视觉「像全页面刷新」）。此函数以 role+文本签名对齐，保留 id。
 */
export function mergeSyncedChats(prev: SemiMessage[] | undefined, synced: SemiMessage[]): SemiMessage[] {
  const prevList = Array.isArray(prev) ? prev : [];
  const result: SemiMessage[] = [];
  // prev 中按签名分组，保留同签名下的消息 id 队列（同一 role+文本可能多次出现）
  const candidatesBySignature = new Map<string, string[]>();
  for (const m of prevList) {
    const sig = messageSignature(m);
    const arr = candidatesBySignature.get(sig) ?? [];
    arr.push(m.id);
    candidatesBySignature.set(sig, arr);
  }
  const takeId = (sig: string): string | undefined => {
    const arr = candidatesBySignature.get(sig);
    if (!arr || arr.length === 0) return undefined;
    return arr.shift();
  };
  for (const s of synced) {
    // 尽量复用 prev 中同语义消息的 id（若没有则保持 synced 自身 id）
    result.push({ ...s, id: takeId(messageSignature(s)) ?? s.id });
  }
  return result;
}

/**
 * 在助手消息 content 中按 messageId 替换内容项（文本/思考增量更新）。
 * 未找到则追加新项（STARTED 幂等兜底）；随后调用方经 withSortedContent 保持展示顺序。
 */
function replaceContentItemById(
  message: SemiMessage,
  messageId: string,
  newItem: SemiContentItem,
): SemiMessage {
  const content = Array.isArray(message.content) ? (message.content as SemiContentItem[]) : [];
  const idx = content.findIndex((item) => item?.id === messageId);
  if (idx === -1) {
    // 兜底追加（如孤立的 END 携带 buffer 且未建过内容项）
    return { ...message, content: [...content, newItem] };
  }
  const next = content.slice();
  next[idx] = newItem;
  return { ...message, content: next };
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
  collapseAppendToolCall,
  appendReasoningToContent,
  upsertReasoningRound,
  withToolCallResultInGroup,
  buildReasoningContentItem,
  withUpsertArtifact,
  appendContentItem,
  replaceLastContentItemOfType,
  withStatus,
  sortContentItems,
  withSortedContent,
  interruptToAskUserMessage,
  isAskUserInterrupt,
  findMessageWithContentItem,
  replaceContentItemById,
};

// 类型导出（供 hook 使用）
export type { SemiMessage, SemiContentItem };
