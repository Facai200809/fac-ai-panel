# 步骤 7：测试补全 + 契约同步 + 全量自检

> 文件：`src/test/` 若干 + `spec/f-ai-chat.md` + 全量校验命令
> 依赖：[步骤 4](./04-page.md)、[步骤 5](./05-router-menu.md)、[步骤 6](./06-chat-model-select.md)

## 目标

补齐 provider/model 数据层与页面测试、更新 `input-configure-area` 既有测试断言、同步 `spec/f-ai-chat.md` 行为契约，最后跑类型检查 / 单测 / 自检保证全绿。

## 模块结构

```
src/test/
├── integration/
│   ├── provider-service.test.ts   ← 新增：mock apis/provider，断言 providerService CRUD 透传
│   └── model-service.test.ts      ← 新增：mock apis/model，断言 list/create/update/remove/setDefault/listOptions 与选项转换
├── component/
│   ├── model/
│   │   └── model-page.test.tsx    ← 新增：渲染「模型管理」页，断言左右布局、选中联动、表单提交、删除确认、设为默认
│   └── f-ai-chat/
│       └── input-configure-area.test.tsx ← 修改：断言模型控件使用注入的 modelOptions（移除 gpt-4o 占位断言）
spec/f-ai-chat.md                  ← 修改：§输入框配置区契约「纯占位」→「接真实数据 /models」
```

## 测试要点（伪代码 / 断言清单）

```ts
// src/test/integration/model-service.test.ts
import { vi } from 'vitest';
vi.mock('@/apis/model', () => ({ modelApi: { listOptions: vi.fn(), /* ... */ } }));
it('listOptions 应把 ModelOption 转换为 ModelSelectOption（value=model_id，label 附 provider 名）', async () => {
  // mock listOptions 返回 [{model_id:'1',model_name:'gpt-4o',provider_name:'openai'}]
  // expect(await modelService.listOptions()).toEqual([{value:'1', label:'gpt-4o (openai)'}])
});
it('setDefault 应透传 apis/model.setDefault', async () => { /* ... */ });
it('createAgent 的 model 选项应变隔离惰性建会话的 model 参数（缺省回退 DEFAULT_MODEL）', async () => { /* ... */ });
```

```tsx
// src/test/component/model/model-page.test.tsx
import { render, screen, fireEvent } from '@testing-library/react';
// mock providerService / modelService
it('默认选中首个 provider 并展示其模型卡片', async () => { /* ... */ });
it('点击左侧 provider 切换右侧模型列表', async () => { /* ... */ });
it('新增模型弹窗 provider_id 锁定为当前选中项', async () => { /* ... */ });
it('设为默认后刷新列表并标记 is_default', async () => { /* ... */ });
it('删除 provider 需二次确认，删除选中项后清空选择', async () => { /* ... */ });
```

```tsx
// src/test/component/f-ai-chat/input-configure-area.test.tsx（修改）
// 原断言"四个控件按 field 组装占位选项(gpt-4o...)"→ 改为：
// 传入 modelOptions=[{value:'m1',label:'gpt-4o (openai)'}] 渲染，断言出现该选项，不再断言静态 MODEL_OPTIONS
```

## `spec/f-ai-chat.md` §输入框配置区契约更新要点

- **MUST** 输入框配置区模型控件选项数据源为后端 `/models` 精简列表（`ModelOption`），由 pages 经 `FAiChatProps.modelOptions` 注入；**MUST NOT** 在 `input-configure-area.tsx` 内联静态模型占位（`gpt-4o` / `claude-3.5`）。
- **MUST** 数据流向为 `pages/chat → modelService.listOptions() → FAiChatProps.modelOptions → InputConfigureArea`（components 不依赖 services）。
- **MUST NOT** 前端提供任何个人 `provider` / `api_key` 配置入口（平台不支持 BYOK；`/models` 仅返回超管启用模型）。
- **MUST** 选中的 `model_id` 经 `onModelSelect` 回传，并经 `chatService.createAgent` 的新增 `model` 选项注入惰性建会话闭包，作为 `createConversation` 的 `model` 参数（覆盖 `DEFAULT_MODEL` 兜底）；`chat-agent.ts` 零改动。
- MCP / Skill / Agent 控件本期仍为占位，不强制更新。

## 全量校验命令

```bash
npx tsc -b
npx vitest run
python .agents/skills/facai-selfcheck/scripts/selfcheck.py --fast
```

## 设计要点

1. **mock 原则**：数据层测试 `vi.mock('@/apis/xxx')`，只测 service 转换与透传，不 mock 被测对象本身（对齐 test-rule §3）。
2. **组件测试用用户视角**：model-page 测试断言「可见文本 / 点击交互」，不经内部 state（对齐 test-rule §3）。
3. **契约先行的 spec 更新**：步骤 6 改动了 f-ai-chat 行为契约，本步骤同步 `spec/f-ai-chat.md` 防止「代码先跑、契约滞后」（对齐 facai-contract 方法论），自检时契约检查才通过。
4. 新增测试归口到 `src/test/` 下的 `integration/` / `component/` 子目录，不污染业务源码（对齐 test-rule §1）。