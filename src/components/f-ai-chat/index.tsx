// index.tsx
// FAiChat 主组件——对外唯一入口。
// 组装 useAgUiChat hook + Semi AIChatDialogue/AIChatInput + 默认 renderers + props 透传，
// 输出一个配置即用的完整对话组件。
import React, { useMemo, useCallback, useEffect } from 'react';
import { AIChatDialogue, AIChatInput, Empty } from '@douyinfe/semi-ui';
import type { UploadProps } from '@douyinfe/semi-ui/lib/es/upload';
import type { DialogueContentItemRendererMap, RenderContentProps } from '@douyinfe/semi-ui/lib/es/aiChatDialogue/interface';
import type { MessageContent } from '@douyinfe/semi-ui/lib/es/aiChatInput/interface';
import type { FileItem } from '@douyinfe/semi-ui/lib/es/upload';
import type { customRequestArgs } from '@douyinfe/semi-ui/lib/es/upload/interface';

import { useAgUiChat } from './use-ag-ui-chat';
import { asToolCallMessage } from './ag-ui-adapter';
import { DEFAULT_ROLE_CONFIG } from './types';
import type { FAiChatProps, AgUiRendererOverrides, ArtifactRenderProps, ChatAttachmentInput } from './types';
import type { ConversationStatus, ResumeEntry, AskUserArgs } from '@/schemas/chat';

import ToolCallRenderer from './renderers/tool-call-renderer';
import ReasoningRenderer from './renderers/reasoning-renderer';
import StepRenderer from './renderers/step-renderer';
import ArtifactRenderer from './renderers/artifact-renderer';
import FileRenderer from './renderers/file-renderer';
import AskUserCard from './renderers/ask-user-card';
import InputConfigureArea from './input-configure-area';
import FShapeLoader from '../f-loader/f-shape-loader';
// ⚠️ 临时联调埋点（讨论完折叠方案后删除本 import 与下方 useEffect）
import { dumpChats } from './debug-dump';

// ════════════════════════════════════════════
// 默认 renderers（简陋版，包装为 (props) => ReactNode）
// ════════════════════════════════════════════

const DEFAULT_RENDERERS: AgUiRendererOverrides = {
  toolCall: (props) => <ToolCallRenderer {...props} />,
  reasoning: (props) => <ReasoningRenderer {...props} />,
  artifact: (props) => <ArtifactRenderer {...props} />,
  file: (props) => <FileRenderer path={props.path} />,
  step: (props) => <StepRenderer {...props} />,
};

// ════════════════════════════════════════════
// 内部辅助函数
// ════════════════════════════════════════════

/** 从 AIChatInput 的 onMessageSend 回调内容中提取纯文本 */
function extractTextFromContent(content: MessageContent): string {
  const items = content.inputContents ?? [];
  return items
    .map((item) => {
      if (typeof item.text === 'string') return item.text;
      if (typeof item.content === 'string') return item.content;
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

/**
 * 单个附件（Semi FileItem）→ 待发送元（ChatAttachmentInput）。
 * 已上传（续聊 attach 即传，响应存 `response.path`）→ 携带 path；否则视为挂起（仅 file，发送时再上传）。
 * `it.fileInstance` 为上传控件保证存在的本地文件实例。
 */
function fileItemToChatAttachment(it: FileItem): ChatAttachmentInput {
  const resp = it.response as { path?: unknown } | undefined;
  const path = typeof resp?.path === 'string' ? resp.path : undefined;
  return {
    file: it.fileInstance!,
    name: it.name,
    ...(path ? { path } : {}),
  };
}

/** 从单条 Reasoning ContentItem 中拼接本轮思考文本（每轮独立成项，内部 output_text 通常仅一段） */
function extractReasoningContent(item: unknown): string {
  const reasoning = item as { content?: { text?: string }[] };
  if (Array.isArray(reasoning?.content)) {
    return reasoning.content.map((c) => c?.text ?? '').join('');
  }
  return '';
}

/**
 * 构建 Semi ContentItem 渲染器 map。
 * 新增 ask_user 注册项——渲染 AskUserCard 并闭包注入 conversationStatus / onAskUserSubmit（ADR-005 §5）。
 */
function buildContentItemRenderer(
  renderers: AgUiRendererOverrides,
  conversationStatus: ConversationStatus,
  onAskUserSubmit: (interruptId: string, payload: string | string[]) => void,
): DialogueContentItemRendererMap {
  const map: DialogueContentItemRendererMap = {};
  if (renderers.toolCall) {
    map['tool_call'] = (item) =>
      renderers.toolCall!({
        toolCall: asToolCallMessage(item),
      });
  }
  if (renderers.reasoning) {
    map['reasoning'] = (item, message) =>
      renderers.reasoning!({
        content: extractReasoningContent(item),
        isStreaming: message?.status === 'in_progress',
      });
  }
  // ── artifact → ArtifactRenderer（产物文件展示，同 batch 聚合为 artifacts 列表）──
  if (renderers.artifact) {
    map['artifact'] = (item) => {
      const artifact = item as { type?: string; artifacts?: unknown };
      const artifacts = (Array.isArray(artifact.artifacts) ? artifact.artifacts : []).filter(
        (a): a is { path: string; suffix?: string; size?: string } => {
          if (typeof a !== 'object' || a === null) return false;
          const p = (a as { path?: unknown }).path;
          return typeof p === 'string';
        },
      );
      return renderers.artifact!({ artifacts });
    };
  }
  // ── file → FileRenderer（用户上传文件引用块，单文件卡片）──
  if (renderers.file) {
    map['file'] = (item) => {
      const fileItem = item as { path?: unknown };
      return renderers.file!({ path: typeof fileItem.path === 'string' ? fileItem.path : '' });
    };
  }
  // ── ask_user → AskUserCard（ADR-005 §5）──
  map['ask_user'] = (item) => {
    const askItem = item as {
      id?: string;
      call_id?: string;
      args?: AskUserArgs;
      result?: string;
    };
    const itemId = askItem.id ?? askItem.call_id ?? '';
    return (
      <AskUserCard
        id={itemId}
        args={askItem.args ?? { question: '' }}
        result={askItem.result}
        conversationStatus={conversationStatus}
        onSubmit={(payload) => onAskUserSubmit(itemId, payload)}
      />
    );
  };
  return map;
}

// ════════════════════════════════════════════
// 主组件
// ════════════════════════════════════════════

const FAiChat: React.FC<FAiChatProps> = (props) => {
  const {
    agent,
    roleConfig: roleConfigProp,
    dialogueProps,
    inputProps,
    // 受控
    chats: controlledChats,
    onChatsChange,
    // 半受控
    initialMessages,
    // 转换与参数
    transformInput,
    runParameters,
    // 用户文件上传回调（pages 注入；挂起附件 / 续聊 attach 上传用）
    uploadFile,
    // 钩子
    onMessagesChange,
    onRunStateChange,
    onError,
    // 终态历史刷新
    onRunFinished,
    onRunStarted,
    syncedMessages,
    // 渲染
    renderers,
    emptyState,
    onArtifactClick,
    // 杂项
    placeholder,
    className,
    style,
    // 受控会话 id（ADR-014：驱动 agent.attach 与内部画布重置，替代 React key 重挂载）
    conversationId,
    // 中断交互
    conversationStatus = 'active',
    // 模型选择（ADR-011 §5，pages 注入 /models 列表）
    modelOptions,
    selectedModelId,
    onModelSelect,
    // agent 选择（ADR-032，pages 注入 /agent/list 已启用列表）
    agentOptions,
    selectedAgentId,
    onAgentSelect,
  } = props;

  // ── 默认角色配置：user 角色名由 pages 经 roleConfig prop 注入登录名；未注入时回退内置默认（'我'）。
  // 组件不读 stores（ARCHITECTURE 红线：components 只依赖 schemas，数据由 pages 注入）。
  const roleConfig = roleConfigProp ?? DEFAULT_ROLE_CONFIG;

  // ── hook：状态机 ──
  const { chats, generating, runState, sendMessage, stopGenerate, resumeRun } = useAgUiChat({
    agent,
    conversationId,
    controlledChats,
    onChatsChange,
    initialMessages,
    transformInput,
    runParameters,
    uploadFile,
    conversationStatus,
    onMessagesChange,
    onRunStateChange,
    onError,
    onRunFinished,
    onRunStarted,
    syncedMessages,
  });

  // ── ask_user 提交 → 构造 ResumeEntry → resumeRun（ADR-005 §2）──
  const handleAskUserSubmit = useCallback(
    (interruptId: string, payload: string | string[]) => {
      const entry: ResumeEntry = {
        interruptId,
        status: 'resolved',
        payload,
      };
      void resumeRun([entry]);
    },
    [resumeRun],
  );

  // ── 合并 renderers（用户覆盖优先）──
  // 默认 artifact renderer 按实例闭包注入 onArtifactClick（ADR-012 决策 3 数据链路）；
  // 用户自定义 artifact renderer 由 ...renderers 后置展开覆盖，仍优先。
  const mergedRenderers = useMemo(
    () => ({
      ...DEFAULT_RENDERERS,
      artifact:
        renderers?.artifact ??
        ((props: ArtifactRenderProps) => (
          <ArtifactRenderer {...props} onArtifactClick={onArtifactClick} />
        )),
      ...renderers,
    }),
    [renderers, onArtifactClick],
  );

  // ── AIChatDialogue 的 renderDialogueContentItem 映射 ──
  // 闭包注入 conversationStatus（AskUserCard 表单/提交锁以原始 status 为权威）+ handleAskUserSubmit，状态切换时 map 重建
  const dialogueContentItemRenderer = useMemo(
    () => buildContentItemRenderer(mergedRenderers, conversationStatus, handleAskUserSubmit),
    [mergedRenderers, conversationStatus, handleAskUserSubmit],
  );

  const Loader = <div
    style={{
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'flex-start',
      height: '100%',
      marginTop: 12,
      gap: 8,
    }}>
    <FShapeLoader />
  </div>;

  // ── 加载态消息内容渲染 ──
  // in_progress + 空 content（尚无首字）→ FShapeLoader 替代 Semi 内置 loading 圆点；其余消息保持默认渲染。
  const dialogueContentRenderer = useCallback(({ message, defaultContent }: RenderContentProps) => {
    const content = message?.content;
    const hasContent = Array.isArray(content) ? content.length > 0 : Boolean(content);
    const isEmptyLoading = message?.status === 'in_progress' && !hasContent && !message?.output_text;
    return isEmptyLoading ? Loader : defaultContent;
  }, []);

  // ── 输入框锁定：waiting 态也禁用（ADR-005 §3）──
  const inputLocked = generating || runState === 'waiting';

  // ── 附件自定义上传（ADR-018：文件上传 + chat 携带 file 块）──
  // Semi AIChatInput 选完文件即触发 customRequest。据此分两段串接后端两段式流程：
  // - 首聊草稿（threadId 为空）：此刻尚无 conversation_id，无法上传 → **挂起不 resolve**，
  //   仅把文件留在附件列表展示；真正上传推迟到 onMessageSend → sendMessage 内 ensureThreadId 后统一传。
  // - 续聊 / 已建会话（threadId 非空）：attach 即用 conversation_id 立即上传，回填 path 供 file 块使用。
  // 未注入 uploadFile（组件无上传能力）时一律挂起（发送时由 sendMessage 报错）。
  const customRequest = useCallback(
    (opts: customRequestArgs) => {
      const { fileInstance, onSuccess, onError } = opts;
      // ⚠️ 临时联调埋点：观察 pick 后 customRequest 是否触发、uploadFile/cid 是否存在
      console.info('[facai-debug] customRequest 触发', JSON.stringify({
        fileName: fileInstance?.name ?? null,
        size: fileInstance?.size ?? null,
        hasUploadFile: !!uploadFile,
        cid: conversationId ?? agent.threadId ?? null,
      }));
      if (!uploadFile) return; // 无上传能力 → 挂起
      const cid = conversationId ?? agent.threadId;
      if (!cid) return; // 首聊草稿，无会话 id → 挂起（发送时再传）
      uploadFile(cid, fileInstance)
        .then((resp) => {
          // ⚠️ 临时联调埋点：上传成功后确认 path 是否回填
          console.info('[facai-debug] customRequest 上传成功', JSON.stringify(resp));
          onSuccess(resp);
        })
        .catch((err) => {
          // ⚠️ 临时联调埋点：上传失败原因
          console.error('[facai-debug] customRequest 上传失败', err instanceof Error ? err.message : String(err));
          // 上传失败：调用方介入错误提示，不 resolve（Semi 会保留文件项并提示上传失败态）
          onError({ status: 0 });
        });
    },
    [uploadFile, conversationId, agent],
  );

  // customRequest 场景下 action 不被实际使用，但 UploadProps 类型要求必填，补占位空串以满足类型契约。
  const uploadProps = useMemo<UploadProps>(() => ({ customRequest, action: '' }), [customRequest]);

  const hasChats = !!chats && chats.length > 0;

  // ⚠️ 临时联调埋点：把真正交给 Semi 的 chats 打表（历史 / 流式两条通道都经此收口）。
  // 讨论折叠 / 隐藏渲染方案结束后，删掉本 useEffect + debug-dump.ts。
  useEffect(() => {
    dumpChats(chats);
  }, [chats]);

  // ── 组装 ──
  return (
    <div
      className={className}
      style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 16, ...style }}
    >
      {/* 对话区 */}
      <div style={{ flex: 1, overflow: 'hidden' }}>
        {hasChats ? (
          // 展开顺序：先 {...dialogueProps} 再写组件自管字段，保证自管字段优先（spec §Semi 原生 props 透传 MUST）
          <AIChatDialogue
            {...dialogueProps}
            // style={{
            //   backgroundColor: 'var(--semi-color-fill-0)',
            //   borderRadius: 12,
            //   boxShadow: 'var(--inset-shadow)',
            //   padding: 8,
            // }}
            chats={chats}
            roleConfig={roleConfig}
            onChatsChange={onChatsChange}
            renderDialogueContentItem={dialogueContentItemRenderer}
            dialogueRenderConfig={{
              ...dialogueProps?.dialogueRenderConfig,
              renderDialogueContent: dialogueContentRenderer,
            }}
          />
        ) : (
          // 空态由调用方经 emptyState 注入；未注入时保留中性 Semi Empty（组件层不耦合任何具体页面/业务空态）
          emptyState ?? <Empty description="暂无会话" />
        )}
      </div>

      {/* 步骤区（STEP_* 事件驱动，简陋版横向排列） */}
      {/* 暂时不做展示，因为后端暂时还没有 STEP_* 事件 */}
      {/* {steps.length > 0 && (
        <div style={{ display: 'flex', gap: 8, padding: '4px 12px', flexShrink: 0 }}>
          {steps.map((s, i) => (
            <React.Fragment key={`${s.stepName}-${i}`}>
              {mergedRenderers.step?.(s)}
            </React.Fragment>
          ))}
        </div>
      )} */}

      {/* 输入区（generating 时显示 loading 卡片替代输入框） */}
      <AIChatInput
        style={{ minHeight: '200px', height: '15vh', border: 'none', borderRadius: 12 }}
        className="f-card-box"
        generating={inputLocked}
        placeholder={placeholder}
        round={false}
        renderConfigureArea={() => (
          <InputConfigureArea
            modelOptions={modelOptions}
            value={selectedModelId}
            onChange={onModelSelect}
            agentOptions={agentOptions}
            agentValue={selectedAgentId}
            onAgentChange={onAgentSelect}
          />
        )}
        onMessageSend={(content) => {
          const text = extractTextFromContent(content);
          // 附件从 content.attachments（Semi FileItem[]）归一为待发送元（含已上传 path 或挂起 file）
          const atts = (content.attachments ?? []).map((it) => fileItemToChatAttachment(it));
          // 文本或附件任一存在即可发送（纯文件消息也合法，chat 含 file 块 + 空 text）
          if (text || atts.length > 0) {
            void sendMessage(text, atts.length > 0 ? atts : undefined);
          }
        }}
        onStopGenerate={stopGenerate}
        // uploadProps 是 Semi 的嵌套对象 prop（UploadProps），必须整体传入，不能展开。
        // 展开成 customRequest= 会让 AIChatInput.props.uploadProps 为 undefined，
        // pick 文件时 UploadFoundation.addFilesToList 解构 onChange 抛 TypeError（传文件无反应）。
        uploadProps={uploadProps}
        {...inputProps}
      />
    </div>
  );
};

export default FAiChat;

// 类型与常量也经入口导出（契约要求）
export type { FAiChatProps, AgUiRendererOverrides, AgUiChatRunState } from './types';
export { DEFAULT_ROLE_CONFIG } from './types';
