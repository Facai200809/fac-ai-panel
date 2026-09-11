# fac-ai-panel 编码流水线（WorkBuddy 版索引）

> 本目录是 `.agents/` 的 **WorkBuddy 镜像**，按 WorkBuddy 自己的目录/格式约定组织，让这套流水线能被 WorkBuddy 原生识别。
> **上游单一事实来源仍是 `.agents/`**（供 Trae / Cursor 等「通用 agent 目录约定」工具使用）。
> 改动请先改 `.agents/`，再执行 `./.workbuddy/sync-from-agents.sh` 同步过来——直接改本目录会造成两处漂移。

---

## WorkBuddy 加载语义（先看这个，决定哪些内容会被自动读到）

| 路径 | WorkBuddy 是否自动加载 |
|---|---|
| `.workbuddy/skills/*/SKILL.md` | ✅ **自动**。项目级技能，会话启动即进入技能清单，模型可直接调用 |
| `.workbuddy/AGENTS.md`（本文件） | ❌ 不会。WorkBuddy 只自动注入**仓库根**的 guidance 文件（`CODEBUDDY.md` → `.codebuddy/CODEBUDDY.md` → `AGENTS.md`，取首个命中，8000 字符处截断） |
| `.workbuddy/rules/*.md` | ❌ 不会。WorkBuddy 没有项目级 rules 扫描机制，需由技能或人工按需读取 |
| `.workbuddy/pipeline.config.yaml` | ❌ 不会。由 `facai-selfcheck` 脚本在运行时读取 |

**结论**：技能自动加载；**仓库根 `AGENTS.md` 会自动注入**（已建，承载精简索引与红线摘要）；`rules/` 全文仍是按需读取。

---

## 目录结构

```
.workbuddy/
├── AGENTS.md                              ← 本索引
├── sync-from-agents.sh                    ← 从 .agents/ 同步镜像（含格式适配）
├── pipeline.config.yaml                   ← 流水线配置（selfcheck 与各 skill 读取）
├── rules/
│   ├── coding-rule.md                     ← 编码规范（TypeScript + React + Semi-UI）
│   ├── test-rule.md                       ← 测试规范（Vitest）
│   └── domain-extra-rule.md               ← 领域专用红线（Semi-UI 设计体系）
├── skills/                                ← facai-* 技能（WorkBuddy 自动加载）
│   ├── facai-init/
│   ├── facai-decision/
│   ├── facai-plan/
│   ├── facai-coding/
│   ├── facai-contract/
│   ├── facai-selfcheck/
│   ├── facai-review/
│   └── semi-design-guide/                 ← 目录名对齐 frontmatter `name`
└── templates/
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
- `semi-design-guide`：Semi Design 组件使用指南（MCP 工具流程 + 最佳实践）

## 关键约定

- **语言**：TypeScript
- **技术栈**：Vite 8 + React 19 + Semi-UI 2 + axios + less + Zustand。AG-UI 事件协议为**自实现**，不是 npm 依赖
- **构建命令**：`npm run build`（= `tsc -b && vite build`）；仅类型检查用 `npx tsc -b`
- **测试命令**：`npm test`（= `vitest run`）
- **Lint 命令**：`npm run lint`
- **源码根**：`src/`
- **路径别名**：`@/` → `src/`（tsconfig + vite 已配置）
- **架构全景**：`../ARCHITECTURE.md`
- **行为契约**：`../spec/`（已就位 8 个领域：chat · f-ai-chat · auth · mcp · skill · agent · tenant · user）
- **决策存档**：`../decisions/`（15 条 ADR）
- **实现计划**：`../docs/plans/`
- **外部资料 / 原始需求**：`../docs/external/`、`../docs/origin-idea/`

## 架构分层速查

```
schemas / assets  (叶子，禁止反向依赖)
apis / components (Layer 1)
services          (Layer 2)
stores            (Layer 3)
pages             (Layer 4)
router            (Layer 5)
```

依赖只能往下走。详见 `../ARCHITECTURE.md`。

## Semi-UI 铁律

- 能用 Semi-UI 组件绝不造轮子；定制优先基于 Semi-UI 拼装/改造
- 样式优先用 Semi-UI 设计 token（`var(--semi-color-*)`），禁止散落硬编码颜色
- 项目已配备 Semi-UI 相关 skill（`skills/semi-design-guide/`）与 MCP，组件选用时充分调用

---

## 自检命令

本副本内的脚本读取 `.workbuddy/pipeline.config.yaml`（即本目录的配置，不再指回 `.agents/`）：

```bash
cd <项目根>
/Users/worker/.workbuddy/binaries/python/envs/default/bin/python \
  .workbuddy/skills/facai-selfcheck/scripts/selfcheck.py --fast
```

## 与 `.agents/` 同步

```bash
./.workbuddy/sync-from-agents.sh          # 预演（只显示将要变更的文件）
./.workbuddy/sync-from-agents.sh --apply  # 实际写入
```

脚本做的事：全量镜像 → 重写副本内的 `.agents/` 路径引用为 `.workbuddy/` → 把
`skills/semi-ui-skills/` 目录名对齐为 frontmatter 里的 `name`。`memory/` 不在同步范围内。

## 仓库根 AGENTS.md（已建立）

仓库根 `AGENTS.md` 是**唯一会被各 agent 工具自动注入**的文件（1899 字符，上限 8000）。它只放「必须立刻知道」的：命令、架构红线、编码红线摘要、按需读取索引、动手前流程；重信息一律指向本目录与 `../spec`、`../decisions`、`../docs`。

注意：WorkBuddy 的 guidance 取值顺序是 `CODEBUDDY.md` → `.codebuddy/CODEBUDDY.md` → `AGENTS.md`，**首个命中即停**。所以**不要在仓库根新增 `CODEBUDDY.md`**，否则根 `AGENTS.md` 会被静默忽略。
