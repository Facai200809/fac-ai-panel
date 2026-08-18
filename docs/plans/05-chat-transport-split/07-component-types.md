# 步骤 07：types.ts / index.tsx 表面对齐

> 文件：`src/components/f-ai-chat/types.ts`、`src/components/f-ai-chat/index.tsx`
> 依赖：[步骤 01](./01-schemas-and-deps.md)（ChatAgentSurface / AgentMessage / RunAgentParameters）、[步骤 06](./06-hook-state-machine.md)（hook 已换新类型）

---

## 目标

FAiChat 组件的对外类型从 `@ag-ui/client` 迁移到 `schemas/agent.ts` 自建表面；**渲染结构零变化**（index.tsx 仅随类型透传，不动 JSX）。

---

## 模块结构

```
src/components/f-ai-chat/types.ts   [改造] 类型来源迁移
src/components/f-ai-chat/index.tsx  [改造] 无 JSX 变化，仅类型联动
```

---

## 核心定义

```typescript
// types.ts 改动
// 移除：import type { AbstractAgent, Message, RunAgentParameters } from '@ag-ui/client';
// 新增：
import type { AgentMessage, ChatAgentSurface, RunAgentParameters } from '@/schemas/agent';

// transformInput 签名：Message[] → AgentMessage[]
transformInput?: (messages: AgentMessage[]) => AgentMessage[];

// runParameters：RunAgentParameters（来自 schemas/agent）
runParameters?: RunAgentParameters;

// agent prop：ChatAgentSurface（自建表面，含 connect/dispose/可空 threadId）
agent: ChatAgentSurface;

// ── 终态历史刷新（补充决策 4）──
/** run 终态（success / error / cancelled）回调：pages 据此拉取该会话历史做权威刷新；waiting 不触发 */
onRunFinished?: () => void;
/** 外部历史同步：run 终态后 pages 适配的后端消息；引用变化时非受控模式整体替换内部 chats */
syncedMessages?: AIChatDialogueProps['chats'];

// AgUiChatRunState / DialoguePassthroughProps / 其余 props 类型不变
```

```typescript
// index.tsx：无渲染结构改动；仅确认以下联动
// - props.agent 类型随之变化（透传给 useAgUiChat）
// - onStopGenerate → stopGenerate（内部 agent.abortRun() → POST /chat/stop，对组件透明）
// - 组件挂载时 hook 内部 agent.connect()，卸载 agent.dispose()（对 index.tsx 透明）
// - 导出区补 re-export `sortContentItems`（供 pages/chat/adapt-messages.ts 引用）——
//   现状 adapt-messages.ts 深路径 import '@/components/f-ai-chat/ag-ui-adapter'，违反
//   coding-rule §2「模块对外可见面：外部只从入口导入」；经 index.ts 统一导出后改为
//   `import { sortContentItems } from '@/components/f-ai-chat'`（pages → components 合法）
```

---

## 调用关系

```
types.ts ──► schemas/agent（ChatAgentSurface / AgentMessage / RunAgentParameters）
index.tsx ──► types.ts + use-ag-ui-chat（无需新 props；页面/组件装配方式不变）
```

---

## 设计要点

1. **零渲染变化**：本步骤是纯类型迁移——`FAiChatProps` 形状不变（agent/transformInput/runParameters 字段名与语义不变），index.tsx 的 JSX、renderers、ask_user 装配全部不动，把改动面压到最小（ADR-006「使 FAiChat 内部状态机改动收敛」）。
2. **组件不再 import `@ag-ui/client`**：`agent`/`transformInput`/`runParameters` 全部改自 `@/schemas/agent`，`@ag-ui/client` 从组件依赖面彻底消失（runtime 与类型双重解除）。
3. **connect/dispose 对组件透明**：通道生命周期由 hook 的 effect 持有（步骤 06），index.tsx 无需新增 props，符合「pages 不直连 SSE」。
