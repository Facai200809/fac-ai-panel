// MessageRecord[] → Semi Message[] 适配（按 batch 散列，不做内容聚合）。
// 纯函数，无副作用，便于单元测试。
// 决策依据：spec/chat.md（历史消息适配规则）。
// selfcheck:ignore-coverage -- 覆盖检查靠字符串匹配 `pages::chat::adapt-messages`，而测试统一经 `@/` 别名导入
// （src/test/unit/adapt-messages.test.ts 与 adapt-messages-cross-batch.test.ts），匹配不上，系已知误报。
// 方案：彻底去掉 group 语义。每个 batch（= 一次 user_input 轮次）的 assistant/tool 消息合成一条
// Semi Message（AI 头像只出现一次），其 content 按后端原始块顺序逐条映射为 ContentItem：
// - text → type:'message'
// - reasoning → type:'reasoning'（不聚合轮数）
// - tool_use → type:'tool_call'（普通工具）/ type:'ask_user'（ask_user）
// - tool_result → 通过同 id 合并回填到对应 tool_call / ask_user（跨 batch 亦匹配）
// - artifact → type:'artifact'（同一 batch 内的产物按 path 聚合进一项 artifacts[]）
// 内容项顺序 = 后端块先后顺序（ADR-017「自然序」）：不做任何按 type 重排，后端块序本身就是
// 「思考 → 提问 / 工具 → 文本」交替的执行叙事序。运行时流式通道同口径（按事件到达序）。
import type { Artifact, ContentBlock, MessageRecord, AskUserArgs } from '@/schemas/chat';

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
  /** artifact（产物）专用：产物条目列表（{path,suffix,size}） */
  artifacts?: Artifact[];
  /** file（用户上传文件引用块）专用：workspace 相对路径 */
  path?: string;
  // ── tool_call / ask_user 通用（ADR-005）──
  /** = tool_use_id = call_id（AskUserMessage.id） */
  id?: string;
  /** 参数（ask_user 的 AskUserArgs 或 tool_call 的 Record<string, unknown>） */
  args?: AskUserArgs | Record<string, unknown>;
  /** 工具调用结果是否为错误 */
  is_error?: boolean;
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
 * 由 artifact 块构造产物条目。
 * suffix / size 缺省时不写字段（保持与后端旧数据缺省语义一致）。
 */
function buildArtifactEntry(block: Extract<ContentBlock, { type: 'artifact' }>): Artifact {
  const art: Artifact = { path: block.path };
  if (block.suffix !== undefined) art.suffix = block.suffix;
  if (block.size !== undefined) art.size = block.size;
  return art;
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
 * MessageRecord[] 适配为 FAiChat initialMessages（按 batch 散列，不做内容聚合）。
 *
 * 映射规则：
 * - user 消息 → 独立 Semi Message（content 为 string）
 * - assistant + tool 消息 → 同一 batch 合并为一条 Semi Message（content 为 ContentItem[]），
 *   保证每个 batch（= 一次 user_input 轮次）的 AI 头像 / 名字只出现一次
 * - text 块 → type:'message' ContentItem
 * - reasoning 块 → type:'reasoning' ContentItem（不聚合轮数）
 * - tool_use 块 → type:'tool_call' ContentItem（普通工具）或 type:'ask_user'（ask_user）
 * - tool_result 块 → 按同 tool_use_id 合并回填 result/is_error 到对应 tool_call/ask_user（跨 batch 亦匹配）
 * - artifact 块 → type:'artifact' ContentItem；同一 batch 内的产物聚合进一项
 *   （`artifacts: [{ path, suffix?, size }]`，同 path 只更新 size），与流式通道粒度对齐
 * - content 完全保留后端原始块顺序（不排序）
 * - system 消息跳过（不展示在对话区）
 */
export function adaptMessages(records: MessageRecord[]): AdaptedMessage[] {
  // ── 先按 created_at 升序稳定排序，再散列 ──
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

  // ── 当前 batch 已建出的 artifact 内容项（对象引用）──
  // 与 currentBatch 同生命周期（flushBatch 时一并置 null），使「每条消息至多一个 artifact 项」，
  // 与流式通道 withUpsertArtifact 的粒度对齐（ADR-016 决策 3）。
  let currentArtifactItem: AdaptedContentItem | null = null;

  // ── 预扫描：tool_use_id → tool_result（{content, is_error}）──
  // 顺序无关配对：/message/list 按 updated_at DESC 返回且无次级排序，同一毫秒落库的
  // tool_use / tool_result 对在返回数组里可能 result 记录排在 use 之前；前端按 created_at
  // 稳定排序后仍保持该错序，若继续「先 use 后 result」单遍配对会漏配 → tool_call 永久 loading。
  // 预扫描建索引后，建 tool_call / ask_user 项时即可直接回填，与到达顺序完全解耦（含跨 batch）。
  const resultById = new Map<string, { content: string; is_error?: boolean }>();
  for (const record of ordered) {
    for (const block of record.content) {
      if (block.type === 'tool_result') {
        resultById.set(block.tool_use_id, { content: block.content, is_error: block.is_error });
      }
    }
  }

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
    // 产物项随 batch 一起收口：下一 batch 重新起一项，避免跨消息把产物塞进同一条
    currentArtifactItem = null;
  };

  for (const record of ordered) {
    const role = adaptRole(record.role);

    // system 消息不展示
    if (role === 'system') continue;

    if (role === 'user') {
      // 先冲刷待提交的 assistant batch
      flushBatch();
      // 用户消息默认展示为纯文本 string；若含 file 块（用户上传文件）则改为 ContentItem[]，
      // 逐块映射 text→message 项、file→file 项（与流式通道 createUserMessageWithFiles 粒度对齐）。
      const fileBlocks = record.content.filter(
        (b): b is Extract<ContentBlock, { type: 'file' }> => b.type === 'file',
      );
      if (fileBlocks.length > 0) {
        const items: AdaptedContentItem[] = [
          { type: 'message', role: 'user', content: [{ type: 'output_text', text: extractText(record.content) }] },
          ...fileBlocks.map((b) => ({ type: 'file', path: b.path })),
        ];
        messages.push({
          id: record.id,
          role: 'user',
          content: items,
          status: 'completed',
          createdAt: record.created_at,
        });
      } else {
        messages.push({
          id: record.id,
          role: 'user',
          content: extractText(record.content),
          status: 'completed',
          createdAt: record.created_at,
        });
      }
      continue;
    }

    // assistant / tool → 按 batch 散列到同一条 ContentItem[] 消息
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
      } else if (block.type === 'reasoning') {
        // ── 推理内容块：独立一条 reasoning（不聚合轮数、不标注 count）──
        currentBatch.items.push({
          type: 'reasoning',
          content: [{ type: 'output_text', text: block.reasoning }],
        });
      } else if (block.type === 'tool_use') {
        // finish：AF 内部收尾信号工具，与 ask_user 同理单独提取——不渲染、直接丢弃
        // （不建 tool_call 项、不入 toolById 索引，其 tool_result 因索引未命中按孤儿丢弃）
        if (block.name === 'finish') continue;
        if (block.name === 'ask_user') {
          // ── ask_user：映射为 type:'ask_user' ContentItem（ADR-005 §1）──
          const askUserItem: AdaptedContentItem = {
            type: 'ask_user',
            id: block.id,
            call_id: block.id,
            args: parseAskUserArgs(block.input),
          };
          const askResult = resultById.get(block.id);
          if (askResult) {
            askUserItem.result = askResult.content;
            askUserItem.is_error = askResult.is_error;
          }
          currentBatch.items.push(askUserItem);
        } else {
          // ── 普通工具调用：独立一条 type:'tool_call' ──
          const parsedArgs =
            typeof block.input === 'string'
              ? safeParseJson(block.input)
              : (block.input as Record<string, unknown> | null);
          const toolItem: AdaptedContentItem = {
            id: block.id,
            type: 'tool_call',
            name: block.name,
            args: parsedArgs ?? undefined,
          };
          const toolResult = resultById.get(block.id);
          if (toolResult) {
            toolItem.result = toolResult.content;
            toolItem.is_error = toolResult.is_error;
          }
          currentBatch.items.push(toolItem);
        }
        // tool_result 块不在此处理：已由上方 resultById 预扫描覆盖（顺序无关、跨 batch 皆可），
        // 孤儿 tool_result（如 finish 的 result）不匹配任何项 → 天然丢弃，不强造展示项
      } else if (block.type === 'artifact') {
        // ── 产物块：同一 batch（= 同一条 Semi Message）内聚合为「一项」──
        // 与流式通道 withUpsertArtifact 粒度对齐（ADR-016 决策 3）：两条通道渲染出的产物卡片数一致，
        // 终态历史刷新不再出现卡片数量突变。同 path 命中时只更新 size（path / suffix 取首次值）。
        if (!currentArtifactItem) {
          currentArtifactItem = { type: 'artifact', artifacts: [] };
          currentBatch.items.push(currentArtifactItem);
        }
        const entries = currentArtifactItem.artifacts ?? [];
        currentArtifactItem.artifacts = entries;
        const hit = entries.findIndex((a) => a.path === block.path);
        if (hit === -1) {
          entries.push(buildArtifactEntry(block));
        } else if (block.size !== undefined) {
          entries[hit] = { ...entries[hit], size: block.size };
        }
      }
    }
  }

  flushBatch();
  return messages;
}