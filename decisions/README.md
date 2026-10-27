# 决策存档（ADR）

本目录存放项目的架构决策记录（Architecture Decision Record），只记录「为什么这么做」，不写「怎么实现」（实现归 `docs/plans/`）。

## 索引

| 编号 | 标题 | 状态 | 日期 | 一句话描述 |
|------|------|------|------|-----------|
| 001 | [Chat 页面 Semi AI 组件方案](./001-chat-page-ai-components.md) | Accepted | 2026-08-11 | 采用 AIChatDialogue + AIChatInput 拆分组件与数据分层 |
| 002 | [Semi-UI × ag-ui 深度封装组件](./002-semi-agui-chat-wrapper.md) | Accepted | 2026-08-11 | 封装 FAiChat 开箱即用组件，ag-ui 事件→Semi 渲染适配 |
| 003 | [真实后端契约适配](./003-real-backend-contract-adaptation.md) | Accepted | 2026-08-11 | 数据层对齐 openapi（/api proxy / snake_case / 分页 / 历史消息已实现） |
| 004 | [用户认证体系（JWT）](./004-user-authentication-jwt.md) | Accepted | 2026-08-11 | localStorage + axios 拦截器 + auth-store + RequireAuth 守卫 |
| 005 | [ask_user 中断交互与 resume](./005-ask-user-interrupt-resume.md) | Accepted | 2026-08-12 | RUN_FINISHED.interrupts 驱动问答卡片 + resume 恢复 + 状态锁定 |
| 006 | [chat 传输拆分与 @ag-ui/client 移除](./006-chat-transport-split.md) | Accepted | 2026-08-14 | GET 建 SSE 通道 + POST 仅发送，自建 agent（类型自建） |
| 007 | [MCP server 管理接入](./007-mcp-management.md) | Accepted | 2026-08-22 | MCP 自身 create/list/get/delete 接入，agent 绑定另建 ADR |
| 008 | [Skill 自己的管理接入](./008-skill-management.md) | Superseded by 013 | 2026-08-22 | Skill 自身 list/get/delete 接入，agent 绑定另建 ADR |
| 009 | [Agent 自身管理接入](./009-agent-management.md) | Accepted | 2026-08-24 | Agent 全 CRUD(list/get/create/update/delete)+启停，含 mcp/skill 装配绑定/解绑 |
| 010 | [租户与用户管理接入](./010-tenant-user-management.md) | Accepted | 2026-08-23 | 租户(仅 super_admin)+用户(admin) 两页 CRUD；排除用户组/日志 |
| 011 | [LLM 模型管理接入](./011-llm-model-management.md) | Accepted | 2026-08-27 | super_admin「模型管理」单页左右布局(Provider+Model)；不支持 BYOK，chat 模型选择切真实 /models |
| 012 | [产物文件预览（jit-viewer + SideSheet）](./012-artifact-preview-jitviewer-sidesheet.md) | Accepted | 2026-09-02 | 产物预览用 jit-viewer 统一渲染，全局 Layout 挂 95% 宽 SideSheet，chat store 驱动显隐 |
| 013 | [Skill 全生命周期管理](./013-skill-full-lifecycle-mgmt.md) | Accepted | 2026-09-02 | 扩 008：upload 上传 + enable/disable 启停 + visibility 可见性 |
| 014 | [会话身份三态合一](./014-chat-conversation-state-unify.md) | Accepted | 2026-09-03 | activeConversationId/chatKey/threadId 合并为单一 conversationId，agent 稳定实例 + attach 切换 |
| 015 | [PPTX 预览切换 pptx-wasm](./015-pptx-preview-switch-pptx-wasm.md) | Accepted | 2026-09-07 | jit-viewer 的 PPTX 解析器黑屏且上游未修，PPTX 类型改走 pptx-wasm，其余类型维持 jit-viewer |
| 016 | [内容项聚合与展示口径](./016-content-item-aggregation-and-display.md) | Accepted | 2026-09-11 | 不折叠全量平铺；工具 args 归一化聚合、artifact 粒度统一、工具卡展示入参与结果 |
| 017 | [内容项展示顺序统一为执行叙事序](./017-content-item-natural-order.md) | Accepted | 2026-09-11 | 内容项顺序 = 自然序（流式按事件到达、历史按后端块序），删除按类型排序；解 016 遗留 |
| 018 | [文件上传与 chat 携带 file 块](./018-file-upload-chat-file-block.md) | Accepted | 2026-09-16 | 首聊挂起/续聊即传的时序经 uploadProps.customRequest + sendMessage 统一上传，消息含 text+file 块 |
| 019 | [Excel 预览 drawing 清洗](./019-xlsx-preview-drawing-sanitize.md) | Accepted | 2026-10-27 | 预览前把 ExcelJS 无法解析的 drawing 替换为空 drawing，规避 anchors 崩溃；错误映射为可下载提示 |

## 状态约定

- **Proposed**：已提出，待评审
- **Accepted**：已采纳，作为当前依据
- **Deprecated**：已废弃，不再生效
- **Superseded by NNN**：被新决策取代（新 ADR 头部需标注 `Supersedes: NNN-xxx`，形成双向链）

## 命名与编号

- 文件名：`NNN-kebab-case-主题.md`，三位零填充（001、002…）
- 编号取现有最大值 +1
- 新建/修订均需同步上方索引表
