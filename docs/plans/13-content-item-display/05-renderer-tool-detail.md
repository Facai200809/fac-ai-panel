# 步骤 5：工具卡展示入参与结果

> 文件：`src/components/f-ai-chat/renderers/tool-call-renderer.tsx`
> 依赖：无（可并行）

---

## 目标

把已经聚合好的 `args` 与 `result` 真正呈现出来：在既有「工具名 + 状态图标」之下，补一个默认折叠的详情区。

---

## 模块结构

```
src/components/f-ai-chat/renderers/
└── tool-call-renderer.tsx   # 组件结构重整：独立 props interface + 新增详情折叠区
```

---

## 核心定义

```tsx
/** 单个工具调用状态标签的 props */
interface ToolCallStatusProps {
  toolCall: ToolCallMessage;
}

/** 单个工具调用渲染的 props */
interface ToolCallRendererProps {
  toolCall: ToolCallMessage;
}

/**
 * 详情区可见性：入参或结果任一非空才渲染折叠面板。
 * - 流式中（尚无 result）：只展示入参
 * - 完成后：入参与结果都展示
 */
const hasArgs = !!toolCall.args && Object.keys(toolCall.args).length > 0;
const hasResult = typeof toolCall.result === 'string' && toolCall.result.length > 0;

// 详情折叠面板（默认收起，与 ReasoningRenderer 形态一致）
<Collapse>
  <Collapse.Panel header="调用详情" itemKey="detail">
    {hasArgs && <pre>{JSON.stringify(toolCall.args, null, 2)}</pre>}
    {hasResult && <pre>{toolCall.result}</pre>}
  </Collapse.Panel>
</Collapse>
```

---

## 调用关系

```
index.tsx  buildContentItemRenderer
        │  map['tool_call'] = (item) => renderers.toolCall!({ toolCall: item as unknown as ToolCallMessage })
        ▼
ToolCallRenderer({ toolCall })              ← toolCall = { id, name, args, result, is_error }
        │
        ├─► ToolCallStatus({ toolCall })     ← 工具名 + loading / 成功 / 失败
        └─► Collapse「调用详情」             ← args（JSON 美化）+ result（原文）
```

---

## 设计要点

1. **默认折叠而非默认展开**：实测单条消息里有 57 个 `tool_call`，其中 `activate_skill` 的结果长达 11911 字。全量展开会让本已 4130px 的消息彻底失控；折叠形态与 `ReasoningRenderer`（`defaultActiveKey` 非流式时为空）保持一致，用户对「可展开详情」已有预期。
2. **入参走 `JSON.stringify(args, null, 2)`**：`args` 是结构化对象，美化后的 JSON 可读性最高；结果 `result` 保持**原文**（后端给的就是文本，二次格式化会破坏原始内容，如脚本输出、文件路径）。
3. **结果区加 `maxHeight` + 内部滚动**：对齐 `ReasoningRenderer` 的 `maxHeight: '20vh'` 做法——长结果不能把对话区推向无限高。
4. **流式中不渲染空详情**：无 `args` 且无 `result` 时完全不渲染折叠面板，避免出现「空面板」噪声；`hasResult` 的统一判定继续复用既有 `result 是 string 且长度 > 0` 口径（与状态图标判定同源，防止出现「图标说完成、详情说没有」的矛盾）。
5. **顺带修正 props 写法**：`coding-rule.md` §8 要求 props 用独立 `interface` `{组件名}Props`，现有文件用的是内联匿名类型；本次既然要改该文件，一并对齐，不另开改动。
6. **全部用 Semi 组件与设计 token**：`Collapse` / `Typography` / `Tag` / `Space` 均为 Semi 原生；颜色继续走 `var(--semi-color-*)`，无硬编码 hex（`domain-extra-rule.md` 红线）。
7. **不引入 diff / 语法高亮**：本次目标是「可见」，不是「好看」；高亮属独立展示决策，避免扩大范围。
