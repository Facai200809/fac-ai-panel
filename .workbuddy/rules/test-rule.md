---
trigger: model_decision
description: 当需要编写测试代码时必看
---

# fac-ai-panel 测试代码规范

> 本规则始终生效。编写或修改任何测试代码前，必须遵守以下全部指令。
> 与 `coding-rule.md` 配套：后者约束业务代码，本文件约束测试代码。
>
> ⚠️ 本文件由 `/facai-init` 根据用户语言 TypeScript + Vitest 生成。

---

## 1. 测试必须归口到 test 目录（红线）

**禁止随地大小测。**

- 测试目录统一归口到 `src/test/`，按层级划分：
  - `src/test/unit/`——单元测试（纯函数 / 工具 / schemas 校验）
  - `src/test/component/`——组件测试（React 组件渲染与交互）
  - `src/test/integration/`——集成测试（services + apis mock）
  - `src/test/fixtures/`——跨功能点共享的 mock 数据与渲染包装
- 测试文件命名：`{被测对象}.test.ts` / `{被测对象}.test.tsx`。
- 测试标识：使用 Vitest 的 `describe` / `it` / `test`，配合 `expect` 断言。
- **业务源码中禁止散落测试**：`src/apis`、`src/services`、`src/stores`、`src/components`、`src/pages` 等业务目录禁止放置 `*.test.*` 文件。
- **临时 debug 代码清理**：`console.log`、`debugger`、注释掉的测试代码在提交前必须清除。

判定口诀：能进测试目录的不内联；能内联的不散落；都不允许污染业务源码。

## 2. 按功能点拆分测试文件（红线）

**禁止把所有测试堆进入口文件。**

- 测试入口文件（如 `src/test/unit/index.ts`）仅作模块登记，**不放测试用例**。
- 测试用例必须按「功能点 / 被测单元」拆分到独立文件：
  - 每个文件聚焦一个功能点，文件名与被测对象对应（如 `chatService.test.ts`）。
  - 多个测试共享的 fixture（mock 数据、渲染包装）放同功能点文件内私有；跨功能点复用的 fixture 上提到 `src/test/fixtures/` 共享文件。
- 反对两个极端：既禁止「一个文件装全部」，也禁止「每个测试一个文件」导致碎片化。

## 3. 测试组织与命名

- **目录划分**：`unit/`（纯逻辑）→ `component/`（组件）→ `integration/`（跨层）。对应被测对象的层级选择目录。
- **命名约定**：测试用例名描述被测行为，用「当…时应…」或英文 `should ... when ...`。
  ```ts
  describe('chatService', () => {
    it('应在收到消息后更新消息列表', () => { ... });
    it('should return empty array when no messages', () => { ... });
  });
  ```
- **断言风格**：统一用 Vitest 的 `expect(x).toBe(y)` / `expect(x).toEqual(y)`。
- **组件测试**：使用 `@testing-library/react` 渲染，按「用户视角」断言（查询可见文本 / 交互），而非断言内部状态。
- **mock 原则**：apis 层用 `vi.mock('@/apis/xxx')` mock 网络请求；不 mock 被测对象本身。

## 4. 提交前自检

新增或移动测试文件后，确认：

```bash
# 运行自检（含测试归口检查）
python .workbuddy/skills/facai-selfcheck/scripts/selfcheck.py --fast

# 运行测试
npx vitest run
```
