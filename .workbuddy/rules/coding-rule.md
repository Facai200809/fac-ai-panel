---
trigger: always_on
---

# fac-ai-panel 编码规则

> 本规则始终生效。编写或修改任何代码前，必须遵守以下全部指令。
> 架构背景详见 `ARCHITECTURE.md`；本文件是落地到代码层的可执行约束。
>
> ⚠️ 本文件由 `/facai-init` 根据用户语言 TypeScript 和架构生成。
> 修改本文件后，同步更新 `.workbuddy/pipeline.config.yaml` 中对应的检测项。

---

## 1. 依赖方向（红线）

> 依赖只能从高层走向低层（叶子方向），禁止反向。详见 `ARCHITECTURE.md` 的依赖矩阵。

分层顺序（底层禁止依赖高层）：

```
schemas / assets  (叶子，Layer 0)
apis / components (Layer 1)
services          (Layer 2)
stores            (Layer 3)
pages             (Layer 4)
router            (Layer 5)
```

- **叶子模块红线**：`schemas/` 与 `assets/` 禁止 `import` 任何业务模块（apis / services / stores / components / pages / router）。
- **apis 红线**：`apis/` 禁止 import services / stores / components / pages / router，只能依赖 `schemas`。
- **services 红线**：`services/` 禁止 import stores / components / pages / router。
- **components 红线**：`components/` 禁止 import services / stores / pages / router（数据由 pages 注入），只能依赖 `schemas` 与 Semi-UI。
- **stores 红线**：`stores/` 禁止 import components / pages / router。

## 2. import 与模块可见性

- **跨模块导入用 `@/` 别名**：顶层模块之间引用必须用 `@/`，例如 `import { Xxx } from '@/schemas/chat'`。
- **同模块内导入用相对路径**：模块内部文件互引用用 `./` 或 `../`，例如 `import { xxx } from './base'`。
- **禁止多级回溯**：禁止出现 `../../..`（三层及以上相对回溯），跨模块请用 `@/` 别名。
- **模块对外可见面**：每个模块目录通过 `index.ts` 统一导出对外 API，外部只从入口导入，不深入内部文件。
- **类型导入用 `import type`**：纯类型引入使用 `import type { Xxx } from '...'`，配合 tsconfig 的 `verbatimModuleSyntax`。

## 3. 错误处理与日志

- **错误向上传播**：业务函数遇错用 `throw new Error('描述')` 抛出，由调用方（pages / stores）统一捕获处理。
- **禁止不安全类型断言**：禁止 `as unknown as`、禁止 `as any`；需要收窄类型请用类型守卫（`typeof` / `in` / 自定义 guard）。
- **慎用非空断言 `!`**：仅在确信非空时使用并附注释说明理由；优先用可选链 `?.` 与空值合并 `??`。
- **禁止 `@ts-ignore`**：必须修复类型错误；若确需绕过用 `@ts-expect-error` 并紧跟注释说明原因。
- **禁止生产代码中的 console**：禁止 `console.log` / `console.debug`；调试日志提交前必须清理。
- **HTTP 错误统一处理**：axios 层（`apis/base.ts`）统一拦截并规范化错误，业务层不重复 try-catch 网络错误。

## 4. 数据结构 / DTO

- **类型定义归口 `schemas/`**：所有接口请求 / 响应结构、业务模型类型在 `schemas/` 定义，按领域拆分文件（如 `chat.ts` / `common.ts`）。
- **schemas 纯类型无逻辑**：`schemas/` 只放 `interface` / `type` / `enum`，不放函数与副作用。
- **API 参数与返回显式标注**：`apis/` 每个接口函数的入参与返回值必须引用 `schemas` 中的类型，禁止内联匿名结构。
- **通用类型放 `schemas/common.ts`**：分页、统一响应包装等跨领域复用类型集中在 `common.ts`。

## 5. 配置

- **配置三处同步**：新增 / 修改配置项时，配置文件、类型定义（schemas）、加载代码三处必须同步更新。
- **环境变量前缀统一**：自定义环境变量使用 `VITE_` 前缀（Vite 规范），通过 `import.meta.env` 读取并附类型声明。
- **禁止硬编码**：API base URL、超时时间等可配置项不得散落在业务代码中，统一在 `apis/base.ts` 或配置模块管理。

## 6. 注释与命名

- **命名风格**：
  - 类型 / 接口 / 组件 / 枚举：`PascalCase`（如 `ChatMessage`、`FCard`）
  - 变量 / 函数 / hook：`camelCase`（如 `fetchMessages`、`useChatStore`）
  - 常量：`UPPER_SNAKE_CASE`（如 `MAX_RETRY`）
- **组件前缀**：自封装通用组件统一 `f-` 前缀目录（如 `f-card/`、`f-icon/`），与 Semi-UI 原生组件区分。
- **注释语言**：注释用中文，简洁说明「为什么」而非「是什么」；复杂逻辑必须注释。
- **JSDoc**：对外导出的工具函数 / hook / 组件 props 补充 JSDoc 说明参数与返回。

## 7. 文件与样式命名（kebab-case）

文件夹、文件名与 less 选择器统一使用 **kebab-case**（全小写 + 短横线连接，如 `chat-history`、`f-card`、`.msg-list-item`）。

- **文件夹命名**：全小写 + 短横线，如 `f-card/`、`f-icon/`、`chat-panel/`；禁止大写、下划线、驼峰、空格。
- **文件命名**：全小写 + 短横线（如 `chat-service.ts`、`use-chat-store.ts`）；以下约定入口与配置文件为例外，保持原名不变：
  - `index.tsx` / `index.ts` / `index.module.less` / `index.css`（目录入口）
  - `main.tsx`、`App.tsx`、`App.css`（Vite/React 根入口）
  - 根级配置文件（`vite.config.ts`、`package.json`、`tsconfig.*.json`、`eslint.config.js` 等）
  - 第三方资源原文件（如字体 `*.ttf`、图标库 svg），避免破坏引用链
- **less 选择器命名**：`.module.less` 内的 class 一律 kebab-case（如 `.msg-list-item`、`.chat-input`）。
  - `vite.config.ts` 已配置 `css.modules.localsConvention: "camelCase"`，kebab-case 选择器会自动映射为 camelCase，tsx 中正常用 `styles.msgListItem` / `styles.chatInput` 访问，无需手动在 less 里写驼峰。
  - 示例：
    ```less
    /* index.module.less */
    .msg-list-item { padding: 8px; }   /* kebab-case */
    ```
    ```tsx
    // index.tsx
    import styles from './index.module.less';
    <div className={styles.msgListItem} />   {/* 自动映射为 camelCase */}
    ```
- **禁止项**：文件名带空格、驼峰目录、大写扩展名（`mk.TTF` 之类第三方资源为例外）。

## 8. 组件写法约定（FC 结构）

所有 React 组件统一使用 `React.FC` 函数组件写法，保持结构一致、可读、便于复用。

- **props 类型独立定义**：props 用独立 `interface` 声明，命名 `{组件名}Props`，不内联匿名结构；扩展三方组件 props 时用 `extends`。
- **统一 FC 声明结构**（仅结构约定，不限制内部是否使用 hooks）：
  ```tsx
  interface FCardProps extends CardProps {
    // 扩展字段
  }

  const FCard: React.FC<FCardProps> = (props) => {
    // 派生状态 / 副作用
    return (
      <Card {...props} />
    );
  };

  export default FCard;
  ```
- **默认导出**：组件文件用 `export default Component` 导出；命名导出仅用于同文件内的子组件或常量。
- **参考实现**：`src/components/f-card/index.tsx`。

## 9. 复用与代码组织

- **Semi-UI 优先**：能用 Semi-UI 组件的绝不造轮子；需定制时优先基于 Semi-UI 组件拼装或改造；确实没有才自写零件，且样式尽量用 Semi-UI 设计 token 而非手写硬编码值。（领域红线详见 `domain-extra-rule.md`）
- **能复用的绝不重新造轮子**：优先复用项目已有代码，避免重复实现已存在的功能。
- **复杂功能先调研社区方案**：引入新依赖前，先确认生态是否已有成熟、维护活跃的库。
- **决定自己造轮子必须有充足理由**：在 commit / PR 说明中给出明确依据。
- **严禁脚本堆叠式的屎山代码**：大段可复用的逻辑必须抽成函数或模块；同一段代码不得在多处复制粘贴。
- **函数与文件长度控制**：单函数不建议超过 100 行，单组件不建议超过 300 行，单文件不建议超过 500 行。非红线，允许破例但需有充足理由。
- **按共性归类**：有共性的文件归纳到同一文件夹，禁止随处散落的单文件。

## 10. 提交前自检

改动后运行自检确认无违规：

```bash
python .workbuddy/skills/facai-selfcheck/scripts/selfcheck.py
```

快速模式（跳过编译，仅静态检查）：

```bash
python .workbuddy/skills/facai-selfcheck/scripts/selfcheck.py --fast
```
