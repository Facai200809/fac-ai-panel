# fac-ai-panel 编码流水线

> 本目录是一套编码流水线（facai- 系列），遵循 `.agents/` 通用 agent 目录约定。
> 本文件由 `/facai-init` 生成，描述项目专属的流水线配置。

## 目录结构

```
.agents/
├── AGENTS.md                              ← 本索引
├── pipeline.config.yaml                   ← 流水线配置
├── rules/
│   ├── coding-rule.md                     ← 编码规范（TypeScript + React + Semi-UI）
│   ├── test-rule.md                       ← 测试规范（Vitest）
│   └── domain-extra-rule.md               ← 领域专用红线（Semi-UI 设计体系）
├── skills/                                ← facai-* 技能 + Semi-UI 指南
│   ├── facai-init/  facai-decision/  facai-plan/  facai-coding/
│   ├── facai-contract/  facai-selfcheck/  facai-review/
│   └── semi-ui-skills/                    ← Semi-UI 指南（frontmatter name 为 semi-design-guide）
└── templates/                             ← /facai-init 模板
```

## 规则

- `rules/coding-rule.md`：`trigger: always_on`——编写代码前必须遵守
- `rules/test-rule.md`：`trigger: model_decision`——编写测试时必看
- `rules/domain-extra-rule.md`：`trigger: always_on`——Semi-UI 设计体系领域红线

## 技能

```
facai-decision   决策建档（ADR，"为什么这么做"）
       │
       ▼
facai-plan       计划生成（模块边界 + 接口 + 伪代码，"怎么实现"）
       │
       ▼
facai-coding     编码实现（计划→代码，完成后自动自检）
       │
       ▼
facai-selfcheck  代码自检（依赖红线 + 编译 + 测试 + 契约同步）
facai-contract   契约更新（行为契约冲突检查与同步）
       │
       ▼
facai-review     语义审核（计划/代码独立审读）
```

- `/facai-init`：项目初始化向导（已执行）
- `/facai-decision`：维护 `decisions/` 决策存档（ADR 新建/修订 + 总纲索引同步）
- `/facai-plan`：依据需求描述与已有决策文档，在 `docs/plans/` 生成分步骤实现计划
- `/facai-coding`：依据 `docs/plans/` 下的计划文档落地为可运行代码，完成后自动调用自检
- `/facai-contract`：行为契约更新方法论——检查契约冲突，按用户最新语义解决
- `/facai-selfcheck`：运行 `selfcheck.py` 对「新代码」执行自动化自检（config 驱动，契约缺失自动修补）
- `/facai-review`：独立语义审核计划与代码——计划冲突向用户提问，代码冲突直接修复

## 关键约定

- **语言**：TypeScript
- **技术栈**：Vite 8 + React 19 + Semi-UI 2 + axios + less + Zustand。AG-UI 事件协议为**自实现**，不是 npm 依赖
- **构建命令**：`npm run build`（= `tsc -b && vite build`）；仅类型检查用 `npx tsc -b`
- **测试命令**：`npm test`（= `vitest run`）
- **Lint 命令**：`npm run lint`
- **源码根**：`src/`
- **路径别名**：`@/` → `src/`（tsconfig + vite 已配置）
- **架构全景**：`ARCHITECTURE.md`
- **行为契约**：`spec/`（已就位 8 个领域：chat · f-ai-chat · auth · mcp · skill · agent · tenant · user，索引见 `spec/README.md`）
- **决策存档**：`decisions/`（15 条 ADR，索引见 `decisions/README.md`）
- **实现计划**：`docs/plans/`
- **外部资料 / 原始需求**：`docs/external/`、`docs/origin-idea/`

> 仓库根另有 `AGENTS.md`，是给各类 agent 工具自动注入的**精简索引**；本文件是其上游补充。

## 架构分层速查

```
schemas / assets  (叶子，禁止反向依赖)
apis / components (Layer 1)
services          (Layer 2)
stores            (Layer 3)
pages             (Layer 4)
router            (Layer 5)
```

依赖只能往下走。详见 `ARCHITECTURE.md`。

## Semi-UI 铁律

- 能用 Semi-UI 组件绝不造轮子；定制优先基于 Semi-UI 拼装/改造
- 样式优先用 Semi-UI 设计 token（`var(--semi-color-*)`），禁止散落硬编码颜色
- 项目已配备 Semi-UI 相关 skill 与 MCP，组件选用时充分调用
