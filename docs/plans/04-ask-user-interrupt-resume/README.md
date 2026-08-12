# 04-ask-user-interrupt-resume 实现计划

> 依据 ADR-005、spec/f-ai-chat.md §中断交互、spec/chat.md §中断态

## 目标

落地 ask_user 中断交互与 resume 恢复机制：解决"第二次发消息无响应"BUG，支持人机协同问答卡片，错误可见，会话状态机驱动输入框锁定。

验证命令：

```bash
npx tsc -b && npx vitest run && python .agents/skills/facai-selfcheck/scripts/selfcheck.py
```

## 架构总览

最终文件结构（新增 + 改造）：

```
src/
├── schemas/
│   └── chat.ts                          [改造] 新增 ConversationStatus、AskUserArgs、AskUserMessage、ResumeEntry
├── components/f-ai-chat/
│   ├── types.ts                         [改造] AgUiChatRunState 增 waiting；AskUserCardProps；FAiChatProps 增 conversationStatus / onAskUserSubmit
│   ├── ag-ui-adapter.ts                 [改造] 新增 interrupt → AskUserMessage 映射函数
│   ├── use-ag-ui-chat.ts                [改造] onRunFinishedEvent 分支 interrupt；新增 resumeRun 动作；输入锁定扩 waiting
│   ├── index.tsx                        [改造] 透传 conversationStatus / onAskUserSubmit；AskUserCard 挂载
│   └── renderers/
│       └── ask-user-card.tsx            [新增] 问答卡片组件（text / single_select / multi_select）
├── pages/chat/
│   ├── adapt-messages.ts                [改造] tool_result 跨 batch 匹配；ask_user tool_use → AskUserMessage 标记
│   └── index.tsx                        [改造] 注入 onError Toast；传 conversationStatus；传 onAskUserSubmit
└── test/
    ├── unit/
    │   └── adapt-messages-cross-batch.test.ts   [新增] 跨 batch tool_result 匹配单测
    └── component/
        └── f-ai-chat/
            └── ask-user-card.test.tsx           [新增] 卡片两态 + 提交回调单测
```

## 步骤索引

| 步骤 | 文件 | 内容摘要 | 依赖 |
|------|------|----------|------|
| 01 | [01-schemas.md](./01-schemas.md) | schemas/chat.ts 新增 ConversationStatus / AskUserArgs / AskUserMessage / ResumeEntry 类型 | 无 |
| 02 | [02-adapter.md](./02-adapter.md) | ag-ui-adapter.ts 新增 interrupt→AskUserMessage 映射；types.ts 扩展 AgUiChatRunState + 新 props | 01 |
| 03 | [03-hook.md](./03-hook.md) | use-ag-ui-chat.ts 扩展 onRunFinishedEvent 分支 interrupt + resumeRun 动作 + 输入锁定 | 01、02 |
| 04 | [04-ask-user-card.md](./04-ask-user-card.md) | 新增 renderers/ask-user-card.tsx 问答卡片（三类型 + 两态） | 01、02 |
| 05 | [05-adapt-messages.md](./05-adapt-messages.md) | adapt-messages.ts tool_result 跨 batch 匹配 + ask_user tool_use 标记 | 01 |
| 06 | [06-page-assembly.md](./06-page-assembly.md) | index.tsx 透传新 props + buildContentItemRenderer 注册 ask_user；pages/chat 注入 onError Toast + conversationStatus | 02、03、04、05 |
| 07 | [07-tests-verify.md](./07-tests-verify.md) | 新增单测 + 全量自检验证 | 01-06 |

## 依赖关系图

```
        01 (schemas)
       /    |      \
      ▼     |       ▼
   02       |     05 (adapt-messages，仅依赖 01)
  (adapter) |  (跨batch匹配)
      │     |
      ▼     |
   03 (hook)
      │
      ▼
   04 (ask-user-card)
      │
      ▼
   06 (page-assembly) ◄── 05
      │
      ▼
   07 (tests-verify)
```

- **可并行**：02 与 05 均只依赖 01，可并行开发
- **06 汇聚点**：依赖 02、03、04、05 全部完成

## 约定

继承 `coding-rule.md` 与 `domain-extra-rule.md`：

- 依赖方向：components → schemas（禁依赖 services/stores/pages）；数据由 pages props 注入
- import：跨模块 `@/`，同模块 `./`；类型用 `import type`
- 命名：PascalCase 类型 / camelCase 变量 / kebab-case 文件
- Semi-UI 优先：卡片用 RadioGroup / CheckboxGroup / TextArea / Button
- 样式用 `var(--semi-color-*)`，禁止硬编码 hex
- 注释中文，说"为什么"
- 禁止 `as any` / `as unknown as` / `@ts-ignore`
