---
trigger: always_on
---

# fac-ai-panel 领域专用规则

> 本文件记录**特定业务领域的架构红线**——那些通用编码规则（`coding-rule.md`）无法覆盖的领域约束。
>
> 与 `coding-rule.md` 的区别：
> - `coding-rule.md`：与语言/架构相关的通用编码规范（向导推导生成）
> - `domain-extra-rule.md`：Semi-UI 设计体系相关的领域红线（本向导引导声明 + 后续补充）
>
> 本文件由 `/facai-init` 引导用户声明（第 3b 步），后续可随时补充。
> 其中可静态检测的条目会同步到 `pipeline.config.yaml` 的 `domain_checks` 段。

## 规则清单

### 1. Semi-UI 组件优先（红线）

**规则描述**：能用 Semi-UI 组件实现的 UI 需求，绝不从零手写。优先级如下：
1. 直接使用 Semi-UI 原生组件
2. 基于多个 Semi-UI 组件拼装组合
3. 在 Semi-UI 组件基础上改造扩展
4. 以上都不满足时才自己写零件，但样式仍尽量用 Semi-UI 设计 token（CSS 变量 `--semi-color-*`）而非手写硬编码值

**理由**：项目深度依赖 Semi-UI 设计体系，统一组件库保证视觉一致性与可维护性，避免重复造轮子产生维护负担。

**检测方式**：人工审核（组件选用是否穷尽 Semi-UI 方案）。

### 2. 样式优先使用 Semi-UI 设计 Token（红线）

**规则描述**：颜色、间距、圆角、字号等样式值，优先使用 Semi-UI 设计 token（CSS 变量 `var(--semi-color-*)`），禁止散落硬编码颜色值。

**理由**：设计 token 统一管理视觉规范，主题切换与暗色模式才能全局生效；散落的硬编码颜色会破坏主题一致性。

**检测方式**：静态检测
- 对应 config `domain_checks`：在 `src/` 下检测硬编码颜色（`#xxxxxx` 六位 hex），提醒改用 `var(--semi-color-*)`。
- 命中后请评估是否能替换为 Semi-UI 设计 token；确有不可替代的场景（如唯一品牌色）可标注保留并说明理由。

### 3. 充分使用 Semi-UI 配套 Skill 与 MCP（约定）

**规则描述**：项目已准备 Semi-UI 相关 skill 和 MCP 工具，涉及 Semi-UI 组件选用、属性查询、设计 token 查询时应充分调用，避免凭记忆臆测组件 API。

**理由**：Semi-UI 组件库 API 庞大且持续更新，借助专用工具保证调用准确、减少返工。

**检测方式**：人工审核。

---

## 补充指引

- 新增领域红线时，在本文件追加章节。
- 若新红线可静态检测（grep 能覆盖），同步在 `pipeline.config.yaml` 的 `domain_checks` 段追加检测项。
- 若新红线涉及行为契约变更，同步调用 `/facai-contract` 更新 `spec/`。
