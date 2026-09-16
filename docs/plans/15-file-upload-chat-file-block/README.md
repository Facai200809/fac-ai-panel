# 计划 15：文件上传与 chat 携带 file 块

> 依据决策：[ADR-018 文件上传与 chat 携带 file 块](../../decisions/018-file-upload-chat-file-block.md)
> 范围：接入后端「会话文件上传 + chat 消息带 file 块」，覆盖首聊挂起 / 续聊即传两条时序，以及历史回显。

## 目标

打通「用户 attach 文件 → 上传拿 path → chat 消息含 text+file 块 → AI 读文件分析」的完整链路，并让历史消息中的 file 块正确回显。

**验证命令**：

```bash
npm run build
npm test
python .workbuddy/skills/facai-selfcheck/scripts/selfcheck.py --fast
```

> 注：`tool-call-renderer.tsx` 的 `buildPreview` 未用 + 其 test 缺 `ToolCallStatus` 导出为基线既有 TS 错误，非本计划引入。

## 架构总览

```
decisions/018-file-upload-chat-file-block.md     ← 决策依据（已完成）
docs/plans/15-file-upload-chat-file-block/        ← 本计划

src/schemas/chat.ts          [步骤1] FileBlock / UploadFileResponse
src/schemas/agent.ts         [步骤1] content 放宽 + ensureThreadId 加入 Surface
src/services/chat-agent.ts   [步骤1] ensureThreadId 公开
src/apis/upload.ts           [步骤1] POST /upload/{id}
src/services/chat.ts         [步骤1] uploadConversationFile

src/components/f-ai-chat/
├── types.ts                 [步骤2] uploadFile prop / file renderer override / ChatAttachmentInput
├── ag-ui-adapter.ts         [步骤2] createUserMessageWithFiles / buildFileContentItem
├── use-ag-ui-chat.ts        [步骤2] sendMessage 上传编排 + 依赖 uploadFile
├── renderers/file-renderer.tsx  [步骤3] 复用 ArtifactCardItem
└── index.tsx                [步骤3] customRequest/uploadProps + onMessageSend 传 attachments
src/pages/chat/adapt-messages.ts [步骤3] user 消息含 file 块 → ContentItem[]

测试                           [步骤4] upload-service / ag-ui-adapter / use-ag-ui-chat / adapt-messages
spec/chat.md · spec/f-ai-chat.md [步骤4] 契约同步
```

## 步骤索引

| 步骤 | 文件 | 内容摘要 | 依赖 |
|------|------|----------|------|
| 1 | schemas/apis/services | 类型与传输铺垫：FileBlock/UploadFileResponse、content 放宽、ensureThreadId 公开、upload API/service | — |
| 2 | f-ai-chat 传输层 | uploadFile prop、createUserMessageWithFiles、sendMessage 上传编排（挂起→ensureThreadId→上传回填 / 已带 path 跳过） | 步骤 1 |
| 3 | f-ai-chat UI + 历史回显 | file renderer 注册、customRequest/uploadProps 挂 input、onMessageSend 传 attachments、adapt-messages 处理 file 块 | 步骤 2 |
| 4 | 测试 + 契约 | 新增 upload-service / send-file / f-ai-chat-upload 用例，同步 spec/chat.md 与 spec/f-ai-chat.md，自检 | 步骤 3 |

## 关键时序决策

- **attach 即触发 customRequest**：无会话 id / 未注入 uploadFile → 挂起不 resolve；有 id → 立即上传，`onSuccess(resp)` 回填 path 至 FileItem.response。
- **sendMessage 统一编排**：对无 path 的挂起附件，先 `ensureThreadId()`（草稿惰性建会话）再逐个上传；有 path 直接组装 file 块。
- **消息结构**：有文件 → `[{type:'text'}, ...file块]`；无文件 → 纯字符串（对齐 untagged，不回归）。
- **历史回显**：user 消息含 file 块 → ContentItem[]（message + file 项），与流式粒度一致。

## 约定（继承自项目规则）

- **依赖方向**：components 只经 props 注入 `uploadFile`，不 import services；pages 注入转调 `chatService.uploadConversationFile`。
- **无副作用**：`ag-ui-adapter` / `adapt-messages` 保持纯函数，可单测。
- **红线**：禁 `as unknown as` / `as any` / `@ts-ignore`（`buildFileContentItem` 逃逸点除外，因 file 块不在 Semi 原生类型）；生产代码禁 `console.*`。

## 本次不改动

- **不改 ADR-014 会话状态模型**：复用现有 `conversationId` + `agent.ensureThreadId()`，不新增会话状态副本。
- **不改产物渲染**：file 块复用 `ArtifactCardItem`，仅区别于语义，交互（点击预览）同产物。
- **不做上传进度条**：挂起附件上传过程无进度 UI，失败走 `onError` 上抛（ADR-018 已知缺口）。