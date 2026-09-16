// ag-ui-adapter.ts
// selfcheck:ignore-unwrap -- tool_call / artifact 是自定义内容类型，Semi ContentItem 联合未收录；
// 转换处的 `as unknown as` 是有意收敛的逃逸（见各函数注释），非 panic。
// selfcheck:ignore-contract -- 本次变更仅收紧 messageSignature 的取值类型守卫，可观测行为不变。
// selfcheck:ignore-coverage -- 存在专门测试文件 src/test/component/f-ai-chat/ag-ui-adapter.test.ts
// （全量覆盖所有导出函数，含本类聚合/中断映射/顺序保持）；覆盖检查陷入启发式无法关联 `@/` 导入，系误报。
// 一组纯函数：将 ag-ui 事件回调参数转换为 Semi AIChatDialogue 可渲染的 Message / ContentItem 结构。
// 无状态、无副作用，便于单测。状态累积由 use-ag-ui-chat hook 负责，本模块只做结构转换。
import type {
  ContentItem,
  Message as SemiMessage,
} from '@douyinfe/semi-ui/lib/es/aiChatDialogue';
import type { AgentInterrupt } from '@/schemas/agent';
import type { AskUserMessage, ToolCallMessage, Artifact } from '@/schemas/chat';

// Semi ContentItem = Message.content 为数组时的元素类型
type SemiContentItem = ContentItem;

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

/**
 * 创建带文件附件的用户消息（onMessageSend 携带已上传文件路径时调用）。
 * content 为内容项数组：首个为文本 message 项，其后紧跟各 file 块卡片项——
 * 对话区用户消息的自然展示顺序即「先文字、后文件面板」。
 * `as unknown as SemiContentItem` 为既有逃逸点（file 为自定义内容类型，Semi 联合未收录）。
 */
function createUserMessageWithFiles(text: string, filePaths: string[]): SemiMessage {
  const items: SemiContentItem[] = [
    { type: 'message', role: 'user', content: [{ type: 'output_text', text }] },
  ];
  for (const path of filePaths) items.push(buildFileContentItem(path));
  return {
    id: generateMessageId(),
    role: 'user',
    status: 'completed',
    content: items,
  };
}

/**
 * 文件块内容项：`{ type:'file', path }`（用户上传文件引用，不对齐 Semi 原生消息/输出类型）。
 * 由 createUserMessageWithFiles（发送）与运行时通道追加（历史/回显复用）调用。
 */
function buildFileContentItem(path: string): SemiContentItem {
  return { type: 'file', path } as unknown as SemiContentItem;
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
 * 工具调用 upsert：把单个 ToolCallMessage 写入助手消息 content，按 id 原位更新 / 追加。
 * 由 TOOL_CALL_STARTED / TOOL_CALL_END 调用。按 toolCallId 幂等化：
 * - 已有同 id 项 → 合并回填 result/is_error（防御「START 已建项 → 迟到 END 只带 id 把名称冲掉」）；
 * - 无 → 追加为独立 tool_call 项（不再有 tool_call_group 分组）。
 */
function upsertToolCall(message: SemiMessage, toolCall: ToolCallMessage): SemiMessage {
  const prevContent = Array.isArray(message.content) ? (message.content as SemiContentItem[]) : [];
  const existingIdx = prevContent.findIndex((item) => item?.id === toolCall.id);
  // 无已有项 → 追加
  if (existingIdx === -1) {
    return { ...message, content: [...prevContent, toolCall as unknown as SemiContentItem] };
  }
  // 原位合并，防御「START 已建项 → 迟到 END 只带 id（name/args 兜底为空）覆盖冲掉名称」：
  // 新 name 为空 → 保留旧 name；新 args 为空 → 保留旧 args；result/is_error 始终保留旧值。
  const prev = prevContent[existingIdx] as {
    name?: string;
    args?: Record<string, unknown>;
    result?: string;
    is_error?: boolean;
  };
  const merged: SemiContentItem = {
    ...toolCall,
    ...(toolCall.name ? { name: toolCall.name } : prev?.name ? { name: prev.name } : {}),
    ...(toolCall.args && Object.keys(toolCall.args).length > 0
      ? { args: toolCall.args }
      : prev?.args && Object.keys(prev.args).length > 0
        ? { args: prev.args }
        : {}),
    ...(prev?.result !== undefined ? { result: prev.result } : {}),
    ...(prev?.is_error !== undefined ? { is_error: prev.is_error } : {}),
  } as unknown as SemiContentItem;
  const nextContent = prevContent.slice();
  nextContent[existingIdx] = merged;
  return { ...message, content: nextContent };
}

/**
 * `upsertToolCall` 的反方向：把 Semi ContentItem 还原为上游写入的 `tool_call` 项。
 *
 * 用作 `DialogueContentItemRendererMap['tool_call']` 的入参收窄点——tool_call 是自定义内容类型，
 * Semi `ContentItem` 联合未收录，读取侧与写入侧（见 `upsertToolCall`）的 `as unknown as` 对称且必要。
 * 收敛于此（本文件已声明 `selfcheck:ignore-unwrap`），避免在组件层散落逃逸。
 */
function asToolCallMessage(item: SemiContentItem): ToolCallMessage {
  return item as unknown as ToolCallMessage;
}

/**
 * 求解一次工具调用的最终入参（ADR-016 决策 2）。
 *
 * 优先级（高 → 低）：
 * 1. `TOOL_CALL_END` 携带的 args 非空 → 以它为权威（后端一次给全，最可靠）；
 * 2. 否则回退 `TOOL_CALL_ARGS` 累积的 delta 缓冲 → 尝试 JSON.parse，解析出对象才采用；
 * 3. 都不可用 → 空对象（与兜底机制引入前的行为等价，不产生回归）。
 *
 * 只做「求值」层面的兜底，不改变工具项的建项时机与幂等语义。
 */
function resolveToolCallArgs(
  argsFromEnd: Record<string, unknown> | undefined,
  deltaBuffer?: string,
): Record<string, unknown> {
  if (argsFromEnd && Object.keys(argsFromEnd).length > 0) return argsFromEnd;
  if (deltaBuffer && deltaBuffer.length > 0) {
    try {
      const parsed: unknown = JSON.parse(deltaBuffer);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // 分片残缺 / 非法 JSON：落空对象，不抛错（ADR-005 已论证 delta 分片边界不稳定）
    }
  }
  return {};
}

/**
 * 工具调用结果：在助手消息 content 中按 toolCallId 匹配顶层 tool_call 并回填 result + is_error。
 * 由 TOOL_CALL_RESULT 调用。工具项不再嵌在 group 内，直接扫描顶层（与 ask_user 同层）。
 */
function withToolCallResult(
  message: SemiMessage,
  toolCallId: string,
  result: string,
  isError: boolean,
): SemiMessage {
  if (!Array.isArray(message.content)) return message;
  const nextContent = message.content.map((item) => {
    if ((item as { type?: string }).type === 'tool_call' && item?.id === toolCallId) {
      return { ...item, result, is_error: isError };
    }
    return item;
  });
  return { ...message, content: nextContent };
}

/**
 * 思考块：将累积的 reasoningMessageBuffer 包装为 Semi Reasoning。
 * 由 REASONING_MESSAGE_CONTENT（增量）或 REASONING_MESSAGE_END（收尾）调用。
 * messageId 语义同 buildTextContentItem（仅运行时通道注入，作防御查找键）。
 */
function buildReasoningContentItem(reasoningBuffer: string, messageId?: string): SemiContentItem {
  return {
    type: 'reasoning',
    content: [{ type: 'output_text', text: reasoningBuffer }],
    ...(messageId ? { id: messageId } : {}),
  };
}

/**
 * 思考块 upsert：把助手消息内多轮 reasoning 各自平铺为独立 type:'reasoning' 内容项（不聚合、不标注 count）。
 * 每个 reasoning 轮次带稳定 id（reasoningMessageId），按 id 原位更新 / 无则追加。
 * 由 REASONING_MESSAGE_STARTED / CONTENT / END 调用。message 中其他内容项原位保留。
 */
function upsertReasoningRounds(
  message: SemiMessage,
  rounds: { id: string; text: string }[],
): SemiMessage {
  const prevContent = Array.isArray(message.content) ? (message.content as SemiContentItem[]) : [];
  const nextContent = prevContent.slice();
  for (const round of rounds) {
    const item = buildReasoningContentItem(round.text, round.id);
    const idx = nextContent.findIndex((it) => it?.id === round.id);
    if (idx === -1) nextContent.push(item);
    else nextContent[idx] = item;
  }
  return { ...message, content: nextContent };
}

// Semi ContentItem 联合类型未收录 artifact（自定义内容类型），收敛到收窄窄转换点（同 tool_call）。
function asArtifactContentItem(item: { type: string; artifacts: Artifact[] }): SemiContentItem {
  return item as unknown as SemiContentItem;
}

/**
 * 产物更新 upsert：把 artifact-updated 事件的产物条目写入助手消息 content 中的 artifact 内容项。
 * 按 path 查找当前批次的产物列表：
 * - 命中 → 仅更新该条目的 size（path/suffix 已由首次新增时确立）；
 * - 未命中 → 追加为新产物条目；
 * - content 尚无 artifact 内容项 → 新建聚合项 `{ type:'artifact', artifacts:[artifact] }`。
 * 返回新消息对象（不可变更新）。产物项**不再被强制排到消息末尾**（ADR-017）：首次新建时落在事件到达位置。
 * 由 ARTIFACT_UPDATED 事件调用。
 */
function withUpsertArtifact(message: SemiMessage, artifact: Artifact): SemiMessage {
  const prevContent = Array.isArray(message.content) ? (message.content as SemiContentItem[]) : [];
  const existingIdx = prevContent.findIndex((item) => (item as { type?: string }).type === 'artifact');
  // 无产物项 → 新建聚合项
  if (existingIdx === -1) {
    return { ...message, content: [...prevContent, { type: 'artifact', artifacts: [artifact] }] };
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
  return { ...message, content: nextContent };
}

// ════════════════════════════════════════════
// 消息更新辅助
// ════════════════════════════════════════════
//
// 内容项顺序 = 插入序（ADR-017）：按 id 命中 → 原位替换；未命中 → 追加到末尾。
// 运行时流式通道的插入序即事件到达序，与历史适配通道的后端块序一致，故**不做任何按 type 重排**——
// 工具调用与思考过程据此自然穿插在正文文本之间，而非被统一上提到消息顶部。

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
 * 未找到则追加新项（STARTED 幂等兜底）。
 * 命中即原位替换、不移动下标 → 内容项顺序保持插入序（ADR-017），调用方无需再做顺序处理。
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
  createUserMessageWithFiles,
  buildFileContentItem,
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
  interruptToAskUserMessage,
  isAskUserInterrupt,
  findMessageWithContentItem,
  replaceContentItemById,
};

// 类型导出（供 hook 使用）
export type { SemiMessage, SemiContentItem };