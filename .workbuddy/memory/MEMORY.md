# fac-ai-panel 项目长期约定

## ⚠️ facai 流水线的两处副本：只有一份会被 WorkBuddy 自动加载

本项目自带一套「facai 编码流水线」。**上游在 `.agents/`（通用 agent 目录约定，供 Trae/Cursor 等工具），WorkBuddy 只认 `.workbuddy/` 这一份镜像。**

| 位置 | WorkBuddy 是否自动加载 |
|---|---|
| `.workbuddy/skills/*/SKILL.md` | ✅ **自动**（项目级技能，会话启动即注入技能清单） |
| `.workbuddy/AGENTS.md`、`rules/*.md`、`pipeline.config.yaml` | ❌ 不会。WorkBuddy 只自动注入**仓库根**的 guidance 文件，见下方精确规则 |

**根目录 guidance 自动注入 — 源码实证**（`workbuddy-server/src/prompts/user/sections/project-context-section.ts`）：

```js
const GUIDANCE_FILES = ["CODEBUDDY.md", ".codebuddy/CODEBUDDY.md", "AGENTS.md"];
const MAX_GUIDANCE_CHARS = 8e3;   // 8000，超出直接截断（追加 "[...too long, omitted...]"）
```

- **first match wins**：按上面顺序取**第一个存在**的文件，后续一律不读 → 若哪天新增根 `CODEBUDDY.md`，`AGENTS.md` 会被**静默忽略**。
- 注入时机：`stage = "first_turn"`，且 `alreadyInjectedUserContext !== true`，且**非 Ask 模式**（Ask 走 `renderAskIdentityContext`，只给名字）。首轮注入后随对话历史常驻本会话。
- 包裹形式：`<project_context>` → `<project_guidance>`（带 `File: <绝对路径>` 抬头）+ 项目结构快照。
- 结构快照 `readProjectLayout` 会**过滤点开头的目录**，所以 `.agents/`、`.workbuddy/` 不出现在快照里。
- **本项目现状（2026-09-11 起）**：仓库根 `AGENTS.md` **已建立**（1899 字符 / 上限 8000），会被自动注入。
  内容刻意保持精简：命令 + 架构红线 + 编码红线摘要 + 按需读取索引 + 动手前流程；重信息指向 `rules/`、`spec/`、`decisions/`、`docs/`。
  维护时**不要往它里面堆细节**——它是索引，不是手册。

**三份索引的职责划分（别搞混）**

| 文件 | 谁读 | 定位 |
|---|---|---|
| `AGENTS.md`（仓库根） | 所有 agent 工具**自动注入** | 精简索引 + 红线摘要，≤8000 字符 |
| `.workbuddy/AGENTS.md` | 人工 / 技能按需读 | WorkBuddy 口径：加载语义、自检命令、副本同步 |
| `.agents/AGENTS.md` | Trae / Cursor 等 | 上游原版，流水线目录与技能说明 |

注意：`sync-from-agents.sh` **排除** `AGENTS.md`，所以 `.agents/` 与 `.workbuddy/` 两份索引是各自独立维护的，改一处不会自动同步到另一处。

所以**每次开始实质工作前，仍要手动读**这几个入口（顺序即优先级）：

| 文件 | 作用 |
|---|---|
| `.workbuddy/AGENTS.md` | 索引 + 架构分层速查 + Semi-UI 铁律 |
| `.workbuddy/rules/coding-rule.md` | `trigger: always_on`，编码前必读（依赖红线 / 禁 `as unknown as` / kebab-case 文件命名 / React.FC 写法 / 文件长度） |
| `.workbuddy/rules/domain-extra-rule.md` | `trigger: always_on`，Semi-UI 设计体系红线（组件优先、设计 token、用 Semi skill+MCP） |
| `.workbuddy/rules/test-rule.md` | `trigger: model_decision`，写测试前必读（归口 `src/test/`，禁止散落） |
| `.workbuddy/pipeline.config.yaml` | 唯一配置入口：架构依赖矩阵 / 检测项 / `spec_mapping` 契约映射 |

**改动只改 `.agents/`，再往 `.workbuddy/` 同步**（`.workbuddy/` 是副本，直接改它会漂移）。同步命令见 `.workbuddy/AGENTS.md` 尾部。

**流水线技能顺序**（在 `.workbuddy/skills/`，按需加载对应 SKILL.md）：
`facai-decision`（写 ADR，只讲为什么）→ `facai-plan`（写 `docs/plans/`，只到伪代码/接口）→ `facai-coding`（落地，完成后自动触发 selfcheck）→ `facai-selfcheck`（脚本自检）／`facai-contract`（同步 `spec/`）→ `facai-review`（纯语义独立审核）。

**约定含义**：任何有架构/机制影响的改动，应先有 ADR（`decisions/`）和计划（`docs/plans/`），再动代码。历史教训：`4d578c7`（相邻同类折叠）与 `28404bb`（撤销）两次改动都**没有 ADR、没有 plan**，跳过了流水线，结果来回翻烧饼。

## 自检命令（务必用补好依赖的解释器）

```bash
cd <项目根>
/Users/worker/.workbuddy/binaries/python/envs/default/bin/python \
  .workbuddy/skills/facai-selfcheck/scripts/selfcheck.py --fast   # 快速模式，跳过编译
```
- 依赖 `pyyaml`，已装在 `/Users/worker/.workbuddy/binaries/python/envs/default`（系统 python 无此包，会直接报错退出）。
- 默认增量范围 = `origin/main` 基准，只检改动文件。

## selfcheck 已知误报（勿盲目"修"）

1. **测试覆盖度误报**：覆盖判定靠字符串匹配 `pages::chat::xxx` / `pages.chat.xxx`，而项目测试统一用 `@/` 别名导入（如 `@/pages/chat/adapt-messages`），匹配不上 → 误报"缺少测试覆盖"。
   既有对策：在源码文件头加 `// selfcheck:ignore-coverage` 注释（`ag-ui-adapter.ts` / `adapt-messages.ts` 均已加）。
2. 其它可用注释：`selfcheck:ignore-contract`（可观测行为不变的改动，抑制契约同步 WARN）、`selfcheck:ignore-unwrap`（确有必要的 `as unknown as` 收敛点，**按文件生效**——`ag-ui-adapter.ts` 已用它授权 tool_call / artifact 这类自定义内容类型的收窄，组件层不得再散落同类逃逸）。
3. **`console.log` WARN 只来自 `src/components/f-ai-chat/debug-dump.ts`**（2026-09-11 起的临时联调埋点，见当日日志；删埋点即消失）。

## 架构分层（依赖只能向下）

`schemas / assets`（叶子，Layer 0）→ `apis / components`（L1）→ `services`（L2）→ `stores`（L3）→ `pages`（L4）→ `router`（L5）
红线：`components/` 只依赖 `schemas` + Semi-UI，**禁止** import services / stores / pages / router（数据由 pages 注入）。

## docs/ 目录实况（写文档前按此为准）

`docs/` 下**只有**三个子目录：`external/`（外部资料）、`origin-idea/`（原始需求）、`plans/`（实现计划）。
模板里出现过的 `docs/design/`、`docs/research/` 在本项目**都不存在**——`docs/design/` 已于 2026-09-11 全部改指 `decisions/`。
**新增文档前先确认目录真实存在，不要照抄模板里的旧路径**（流水线模板曾长期带着这些幽灵目录）。

另：`.agents/` 与 `.workbuddy/` 的流水线文件（`rules/`、`skills/`、`templates/`、`pipeline.config.yaml`）**只需改 `.agents/`**，
再跑 `./.workbuddy/sync-from-agents.sh --apply`；脚本会镜像 + 把副本内 `.agents` 路径改写为 `.workbuddy`。
只有两份 `AGENTS.md` 是各自独立维护的（被同步排除）。
