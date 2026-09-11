# fac-ai-panel

React 19 + Vite + Semi-UI 的 AI 控制台前端（TypeScript）。AG-UI 事件协议是本项目**自实现**的，不是 npm 依赖。

本文件是**索引**，不是手册：只写必须立刻知道的，其余按需读取，不要凭记忆猜组件 API。

## 命令

```bash
npm run dev      # 开发服务器
npm run build    # tsc -b && vite build
npm test         # vitest run
npm run lint     # eslint .
```

## 架构红线：依赖只能向下

```
schemas / assets   叶子：禁止 import 任何业务模块
apis / components  components 只能依赖 schemas + Semi-UI，数据由 pages 注入
services → stores → pages → router
```

跨模块导入用 `@/` 别名；禁止 `../../..` 三层回溯；模块对外只从 `index.ts` 导出。

## 编码红线（摘要，全文见 rules/）

- 禁 `as unknown as` / `as any` / `@ts-ignore`；生产代码禁 `console.log`
- 文件夹、文件名、less 选择器一律 kebab-case；tsx 里用 `styles.msgListItem`（camelCase 映射已配）
- 组件统一 `React.FC` + 独立 `{组件名}Props` interface + `export default`；自封装组件放 `f-` 前缀目录
- 类型归口 `src/schemas/`（纯类型无逻辑）；测试归口 `src/test/`，禁止散落在业务目录
- Semi-UI 优先，能拼装不手写；样式用 `var(--semi-color-*)`，禁硬编码 hex

## 按需读取（用到再读，不要全读）

| 要找 | 位置 |
|---|---|
| 架构全景、依赖矩阵 | `ARCHITECTURE.md` |
| 编码规则全文 | `.workbuddy/rules/coding-rule.md` |
| 测试规范 | `.workbuddy/rules/test-rule.md` |
| Semi-UI 领域红线 | `.workbuddy/rules/domain-extra-rule.md` |
| 行为契约（改接口必看） | `spec/` — chat · f-ai-chat · auth · mcp · skill · agent · tenant · user |
| 历史决策「为什么这么做」 | `decisions/`（15 条 ADR，`README.md` 是总索引） |
| 实现计划 | `docs/plans/` |
| 外部资料 / 原始需求 | `docs/external/`、`docs/origin-idea/` |
| 流水线技能、自检、副本同步 | `.workbuddy/AGENTS.md` |

`.agents/` 与 `.workbuddy/` 是同一套流水线的两份副本：前者供 Trae / Cursor 等工具，后者是 WorkBuddy 镜像（技能随会话自动加载）。**只改 `.agents/`，再跑 `.workbuddy/sync-from-agents.sh` 同步。**

## 动手前

1. 有架构 / 机制影响的改动：先写 ADR（`decisions/`）→ 再写计划（`docs/plans/`）→ 再动代码
2. 改完自检：`python .workbuddy/skills/facai-selfcheck/scripts/selfcheck.py --fast`
3. 动到 `schemas / apis / services / stores / pages` 时留意 `spec/` 契约同步（自检会报 WARN）

---

维护提示：WorkBuddy 按 `CODEBUDDY.md` → `.codebuddy/CODEBUDDY.md` → `AGENTS.md` 顺序取**首个命中**，并在 8000 字符处**静默截断**。因此根目录不要新增 `CODEBUDDY.md`，本文件也保持精简。
