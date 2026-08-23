# 行为契约（spec）

本目录存放项目的行为契约文档。行为契约描述模块/组件对外暴露的确定性行为，作为开发与自检的参照基线。

## 用途

- `facai-selfcheck` 的「行为契约同步」检查会读取本目录下的 `.md` 文件。
- 当契约相关源码发生变更时，需同步更新对应的 spec 文档。

## 契约索引

| 契约文件 | 覆盖源码 | 一句话描述 |
|----------|----------|-----------|
| [chat.md](./chat.md) | `schemas/chat.ts`、`schemas/common.ts`、`apis/chat.ts`、`apis/conversation.ts`、`apis/base.ts`、`services/chat.ts`、`services/chat-agent.ts`、`stores/chat.ts`、`pages/chat/` | chat 领域类型/接口/业务/状态/页面的确定性行为（对齐真实 openapi；chat 走两段式传输：POST 发送 + GET SSE 通道 + POST 停止） |
| [auth.md](./auth.md) | `schemas/auth.ts`、`apis/auth.ts`、`services/auth.ts`、`stores/auth.ts`、`pages/login/`、`router/RequireAuth.tsx` | auth 领域登录/JWT 持久化/路由守卫的确定性行为 |
| [f-ai-chat.md](./f-ai-chat.md) | `components/f-ai-chat/`、`schemas/agent.ts` | Semi-UI × ag-ui 协议封装组件 FAiChat 的职责/事件映射（防御式增量模型）/分层/边界 |
| [mcp.md](./mcp.md) | `schemas/mcp.ts`、`apis/mcp.ts`、`services/mcp.ts`、`pages/mcp/` | MCP server 管理的确定性行为（对齐 openapi：create/list/get/delete + 启停 + 重新握手） |
| [skill.md](./skill.md) | `schemas/skill.ts`、`apis/skill.ts`、`services/skill.ts`、`pages/skill/` | Skill 自身管理的确定性行为（对齐 openapi：list/get/delete，无 create/enable） |
| [tenant.md](./tenant.md) | `schemas/tenant.ts`、`apis/tenant.ts`、`services/tenant.ts`、`pages/tenant/` | 租户管理的确定性行为（对齐 openapi：create/list/get/update/delete；仅 super_admin） |
| [user.md](./user.md) | `schemas/user.ts`、`apis/user.ts`、`services/user.ts`、`pages/user/` | 用户管理的确定性行为（对齐 openapi：create/list/get/update/delete + 改密；admin 门槛） |

## 契约优先级

- 契约与代码冲突时：**契约正确 → 修代码**；**契约过时 → 先更新契约再调代码**。
- 契约变更需经确认，变更原因记录在 commit message 中。
- 契约若源于新决策，先经 `/facai-decision` 建档（见 `decisions/`）。

## 约定

- 每个核心模块/组件一份契约文件，命名为 `<module>.md`。
- 契约内容应包含：模块职责、对外导出（类型/函数）、关键行为约定、边界条件。
- 用 `MUST` / `SHOULD` / `MUST NOT` 术语，中文书写。
- 契约由 `pipeline.config.yaml` 的 `spec_mapping` 段映射到源码路径。
