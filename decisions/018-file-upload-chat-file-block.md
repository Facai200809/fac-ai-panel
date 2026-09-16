# 018-文件上传与 chat 携带 file 块

- 状态：Accepted
- 日期：2026-09-16
- Supersedes：无

## 背景与问题

后端 openapi 新增了「会话文件上传」与「chat 携带文件」能力（docs/external/openapi.yaml）：

- `POST /upload/{conversation_id}`：multipart 上传单个文件，返回 `UploadFileResponse{filename, path, size}`，`path` 为会话工作空间的相对路径（如 `uploads/report.md`）。
- `POST /chat`：`AguiMessage.content` 支持块数组（serde untagged 兼容旧纯字符串），其中新增 `file` 块（`{type:'file', path}`）。AI 据此调 `read_file` 读取分析。

前端需要接入该能力，并遵循一个关键时序约束：

- **首聊带文件**：先建 conversation → 用 `conversation_id` 上传拿 `path` → chat 消息含 text + file 块。**但 attach 文件动作发生时还没有 conversation_id（草稿态），无从上传，只能先把文件「挂起」。**
- **续聊带文件**：attach 文件时 conversation 已存在，立即上传拿 `path`，无需等 chat 发起时再传。

需决策：前端如何在「草稿态无法上传」与「发送时必须已传」之间平滑衔接。

## 决策

采用两段式上传衔接方案：

1. **组件层（FAiChat）不感知上传时序，只声明能力**：经 `FAiChatProps.uploadFile(conversationId, file)` 注入上传回调（pages 提供，转调 `chatService.uploadConversationFile` → `uploadApi.upload`）。组件不 import services，保持架构红线。
2. **Semi AIChatInput 原生 `uploadProps.customRequest` 承载「挂起或即传」判断**：
   - 有 `conversationId`（读完 `conversationId ?? agent.threadId` 非空）→ 立即上传，`onSuccess(resp)` 把 `path` 回填进 FileItem。
   - 无会话 id 或未注入 `uploadFile` → **不 resolve（挂起）**，文件停留在附件列表展示，发送时再传。
   - 依赖：`canSend()`（Semi）只检查「有文本或附件」，不检查上传状态，故首聊挂起不会死锁输入框。
3. **`sendMessage(text, attachments)` 内统一编排上传**：
   - 对仍挂起（无 `path`）的附件：若无 `uploadFile` 先报错返回；否则 `ensureThreadId()`（草稿惰性建会话、回填 id）→ 逐个 `uploadFile`，回填 `path`。
   - 已带 `path` 的附件（续聊 attach 即传）不再上传。
   - 组装 user 消息：有文件 → 块数组 `[{type:'text',...}, ...file块]`；无文件 → 纯字符串（对齐后端 untagged，行为不回归）。
4. **历史回显**：`adaptMessages` 对含 `file` 块的 user 消息，content 输出为 ContentItem[]（message 项 + file 项），与流式通道 `createUserMessageWithFiles` 粒度一致。
5. **渲染**：新增 `file` renderer，复用 `ArtifactCardItem`（仅传 `{path}` 即自动推导标题/后缀）。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
|------|------|------|----------|
| uploadProps.customRequest 承接挂起/即传判断 + sendMessage 统一上传 | 上传时序完全封装在组件；首聊/续聊同一套代码；不引入额外上传状态副本 | 附件在上传中外观依赖 Semi 状态，自定义面板时需留意 | ✅ |
| 首个会话手动在页面建好再 attach | 逻辑简单 | 破坏「首聊即聊」体验，需用户先建会话；与现有草稿惰性建会话冲突 | ❌ |
| 组件自行 ensureThreadId + 上传（不经 uploadFile 注入） | 调用方少传 props | components 依赖 services，违反架构红线 | ❌ |
| 每次发送都重新上传所有附件 | 少一个「挂起」分支 | 续聊重复上传浪费、时序不稳（发送前上传未完成） | ❌ |

## 理由

1. **时序用 customRequest 自然表达**：Semi 选完文件即触发 customRequest，此处的「无 id 挂起 / 有 id 即传」判断正好对应首聊/续聊语义，无需在组件外另做分支。
2. **上传动作收敛在 sendMessage 一处**：发送前对挂起文件的统一 `ensureThreadId + upload` 保证「chat 发起时必有 path」，与后端两段式（先上传拿 path，再进 chat）严格对齐。
3. **`ensureThreadId` 已存在且幂等**（ADR-014 会话状态统一）：复用而非新建会话创建路径，首聊建会话与续聊复用会话走同一逻辑。
4. **依赖注入而非 import**：组件不感知 services，满足 components 只依赖 schemas 的红线，保持可单测（测试以注入的 `uploadFile` mock 验证编排）。
5. **历史回显对齐流式粒度**：避免同一会话出现「流式显示为用户文件卡片、刷新后丢失/变形」，两条通道产物一致。

## 正面后果

- 首聊/续聊带文件的上传时序统一封装在 FAiChat，调用方只需注入一个 `uploadFile` 回调。
- 无文件的消息走原路径（纯字符串），可观测行为不回归。
- 历史刷新后文件块与新增 `file` renderer 对齐渲染，用户文件引用可见。

## 负面后果与缓解

- 负面点：`file` 块渲染复用 `ArtifactCardItem`，与产物卡片视觉同型，可能被误认为产物 → 缓解：文件为可点预览（`onArtifactClick` 链路），交互上等价；语义区分留待后续。
- 负面点：草稿 hang 住的附件如果直接点发送，会先 `ensureThreadId` 再传，期间 UI 无上传进度展示 → 缓解：`canSend()` 不阻塞输入，整体为异步发送，上传失败走 `onError` 上抛。

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-09-16 | 初次建档 |