# 计划：用户文件上传 + chat 携带 file 块

## Context（为什么做）
后端 openapi（`docs/external/openapi.yaml`）已更新，新增：
- `POST /upload/{conversation_id}`（multipart，字段 `file`）→ `UploadFileResponse{filename,path,size}`，path 为 workspace 相对路径（如 `uploads/report.md`）。
- `POST /chat` 的 `AguiMessage.content` 支持块数组 `[{type:"text",text},{type:"file",path}]`（serde untagged 兼容旧纯字符串）。

前端需让用户能在对话中上传文件并由 AI 读取分析。目标流程（用户明确指定）：
- **首聊（草稿，无 conversation_id）带文件**：先建 conversation → 用 conversation_id 上传挂起文件拿 path → chat 消息 content 含 text + file 块。attach 文件动作时**尚未上传，仅挂起**。
- **续聊（已有 conversation_id）带文件**：attach 文件动作时**立即上传拿 path**，无需等 chat 发起。

交付范围：上传发送链路 + 历史消息中 file 块回显（完整交付）。

## 关键设计决策
1. **`AgentMessage.content` 从 `string` 放宽为 `string | ContentBlock[]`**，POST /chat 对旧纯文本 / 新版块数组均透传（对齐后端 untagged）。
2. **`ChatAgentSurface` 新增幂等方法 `ensureThreadId()`**（现有私有 `ChatAgent.ensureThreadId` 改公开入接口）——作为「上传前必先建会话」且幂等的前置钩子（草稿建会话语义不变）。
3. **上传编排归口**：
   - 首聊挂起文件的上传 → `use-ag-ui-chat.sendMessage` 内部（先 `ensureThreadId` → 逐个 `uploadFile` → 组装 text+file 块）。
   - 续聊 attach 即上传 → `index.tsx` 配 `AIChatInput.uploadProps.customRequest`（有会话则调 `uploadFile` 并把 path 写进 `attachment.response`；无会话则挂起不 resolve）。
4. **文件块不带 name**（对齐后端 `{type:'file',path}`）；展示侧从 path 推导标题/后缀，复用 `ArtifactCardItem`。
5. **文件块渲染**：新增独立 `file` renderer（一行一个文件卡片，复用 artifact 卡片视觉）；历史回显在 `adapt-messages` 处理 file 块。

## 步骤与文件改动

### 0. 前置文档（架构影响，遵守项目 ADR→计划→代码惯例）
- 新建 `decisions/018-user-file-upload-chat-file-block.md`（记录上述决策 1/2/3 与"文件块不带 name"）。
- 实现计划文档 `docs/plans/15-file-upload-chat-file-block/`。
- 契约同步 `spec/chat.md`（AgentMessage.content 新形态 + file 块）、`spec/f-ai-chat.md`（新 prop `uploadFile` + 附件生命周期）。

### 1. 类型层
- `src/schemas/chat.ts`：
  - 新增 `interface FileBlock { type:'file'; path:string }` → 并入 `ContentBlock` 联合。
  - 新增 `interface UploadFileResponse { filename:string; path:string; size:string }`。
  - export 追加 `FileBlock`、`UploadFileResponse`。
- `src/schemas/agent.ts`：
  - `AgentMessage.content?: string` → `string | ContentBlock[]`（自 `./chat` 导入 `ContentBlock`）。
  - `ChatAgentSurface` 新增 `ensureThreadId(): Promise<void>`（注释：幂等，供文件上传编排在 runAgent 前显式建会话）。

### 2. 传输/API 层
- `src/services/chat-agent.ts`：`private ensureThreadId` → `async ensureThreadId`（实现不变，`runAgent`/`ensureThreadId` 复用，天然幂等）。
- 新增 `src/apis/upload.ts`（refer `apis/skill.ts` preview 写法，axios `http` 自动注入 Bearer，multipart 不手动设 Content-Type）：
  ```
  UPLOAD_PATHS.upload = (id) => `/upload/${id}`
  uploadApi.upload(conversationId, file: File): Promise<UploadFileResponse>
  ```
- `src/services/chat.ts`：新增 `uploadConversationFile(conversationId, file)` 转调 `uploadApi.upload`。

### 3. 组件层（f-ai-chat）
- `src/components/f-ai-chat/types.ts`：
  - 新增 `interface ChatAttachmentInput { file: File; name: string; path?: string }`（已上传带 path，挂起只有 file）。
  - `FAiChatProps` 新增 `uploadFile?: (conversationId: string, file: File) => Promise<UploadFileResponse>`。
  - `AgUiRendererOverrides` 新增 `file?: (props:{path:string})=>ReactNode`。
- `src/components/f-ai-chat/ag-ui-adapter.ts`：
  - 新增 `createUserMessageWithFiles(text:string, filePaths:string[]): SemiMessage`（content = text message 项 + 各 `{type:'file',path}` 项；`as unknown as SemiContentItem` 既有逃逸点）。
  - 新增 `buildFileContentItem(path:string): SemiContentItem`。
  - export 追加两函数。
- `src/components/f-ai-chat/use-ag-ui-chat.ts`：
  - `sendMessage(text, attachments?: ChatAttachmentInput[])`。
  - `UseAgUiChatParams.uploadFile` 同 types。
  - sendMessage 内、构造 agentUserMessage **前**：收集 `pending = attachments.filter(!path)`；若 pending 非空 → `await agent.ensureThreadId()` → `await Promise.all(pending.map(a => uploadFile(agent.threadId!, a.file)))` 回填 `a.path`。`uploaded = attachments.filter(有 path).map(path)`。
  - 组装：`uploaded.length ? createUserMessageWithFiles(text, uploaded) : createUserMessage(text)`；`agentUserMessage.content = uploaded.length ? [{type:'text',text}, ...uploaded.map(p=>({type:'file',path:p}))] : text`（无附件保持纯字符串，行为不回归）。
  - useCallback dep 追加 `uploadFile`。
- 新增 `src/components/f-ai-chat/renderers/file-renderer.tsx`：`FileRenderer({path})` → `<ArtifactCardItem artifact={{path}} index={0} />`。
- `src/components/f-ai-chat/index.tsx`：
  - 顶部新增纯函数 `fileItemToChatAttachment(it: FileItem): ChatAttachmentInput`（读 `it.fileInstance!`；path 取 `it.response?.path`）。
  - `customRequest`（useCallback，依赖 conversationId/agent/uploadFile）：`hasConv = !!(conversationId || agent.threadId)`；无会话或未注入 uploadFile → **挂起（不调 onSuccess/onError，附件停在上传态）**；否则 `uploadFile(conversationId||agent.threadId!, fileInstance).then(resp => onSuccess(resp)).catch(err => onError(err))`。
  - 组装 `uploadProps`（`customRequest` + 空 `onUploadChange`）挂到 `<AIChatInput uploadProps={uploadProps} ...>`（`...inputProps` 之后，自管字段优先）。
  - `onMessageSend`：`text = extractTextFromContent(content)`；无 text 则 return（维持语义）；`atts = (content.attachments??[]).map(fileItemToChatAttachment)`；`sendMessage(text, atts.length?atts:undefined)`。
  - `DEFAULT_RENDERERS.file` + `buildContentItemRenderer` 增 `map['file']`。
- `src/pages/chat/adapt-messages.ts`：
  - 新增 `buildUserContent(text, filePaths)`：无 file → 返回字符串（旧语义）；有 → 返回 `[{type:'message',role:'user',content:[{type:'output_text',text}]}, ...filePaths.map(p=>({type:'file',path:p}))]`。
  - user 分支：`filePaths = record.content.filter(type==='file').map(path)`；`content: buildUserContent(text, filePaths)`。

## 验证
- 手动（`npm run dev`）：
  1. 首聊 attach 文件 + 文字 → 发送：会话创建 → 文件上传 → 消息区"文字 + 文件卡片"，AI 能 read_file。
  2. 续聊 attach 文件 → 附件立即上传完成 → 发送 → content 携 text+file，卡片回显。
  3. 刷新/切会话 → 历史 user 消息里的 file 块以卡片展示。
  4. 挂起未发送切换会话 → 不产生脏会话（草稿只在真正发送才建会话）。
- `npm test`（受影响：`use-ag-ui-chat.test.ts` mock agent 用 `as unknown as` 强转不受 interface 变更影响；`chat-agent.test.ts`、`adapt-messages.test.ts`、`adapt-messages-cross-batch.test.ts` 回归；新增 `upload-api.test.ts`、`use-ag-ui-chat-send-file.test.ts`、`f-ai-chat-upload.test.tsx` 覆盖上传编排各分支与自定义请求续聊上传/首聊挂起）。
- `npm run build`。
- `python .workbuddy/skills/facai-selfcheck/scripts/selfcheck.py --fast`（契约同步 WARN 用 facai-contract 语义判断后落 spec）。

## 明确不做（非目标）
- 上传失败后的会话回滚提示增强（错误提示已有 onError Toast，草稿建会话语义可接受）。
- 点击已上传文件卡片打开 `/media/{id}/{path}` 预览联动（后续可复用 `openArtifactPreview`）。
- 多文件并发上限 / 顺序强约束。