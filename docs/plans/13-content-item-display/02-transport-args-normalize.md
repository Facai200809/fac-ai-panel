# 步骤 2：传输层工具入参归一化 + 增量事件分发

> 文件：`src/services/chat-agent.ts`
> 依赖：[步骤 1](./01-schemas-agent-args.md)（`ToolCallArgsPayload`）

---

## 目标

修掉 `TOOL_CALL_END.toolCallArgs` 的「非对象 → `{}`」静默降级（实现与计划文档
`docs/plans/05-chat-transport-split/03-chat-agent-transport.md:180` 的 `obj(...)` 归一化相左），
并补上 `TOOL_CALL_ARGS` 的分发分支。

---

## 模块结构

```
src/services/
└── chat-agent.ts     # 追加 1 个模块私有函数 + 1 个 case 分支 + 改造既有 case
```

---

## 核心定义

```ts
/**
 * 工具入参归一化：把后端可能下发的三种形态收敛为对象。
 * - 对象（非数组、非 null）→ 原样返回
 * - JSON 字符串 → 尝试 JSON.parse，解析出对象才采用
 * - 其余（数组 / null / 非法 JSON / 其它类型 / 空串）→ 空对象
 *
 * 归一化只做「形态收敛」，不做任何字段裁剪；解析失败 MUST NOT 抛错，
 * 也不能让调用方丢失后续事件（保持既有「静默不崩」的容错基调）。
 */
function normalizeToolCallArgs(value: unknown): Record<string, unknown> {
  // …（实现见编码阶段）
}
```

```ts
// dispatch(raw) 内

case 'TOOL_CALL_END':
  if (typeof raw.toolCallId === 'string') {
    sub.onToolCallEndEvent?.({
      toolCallId: raw.toolCallId,
      toolCallName: typeof raw.toolCallName === 'string' ? raw.toolCallName : '',
      toolCallArgs: normalizeToolCallArgs(raw.toolCallArgs),   // ← 唯一改动点
    });
  }
  break;

// 新增：入参增量（兜底来源，见 ADR-016 决策 2）
case 'TOOL_CALL_ARGS':
  if (typeof raw.toolCallId === 'string' && typeof raw.delta === 'string') {
    sub.onToolCallArgsEvent?.({ toolCallId: raw.toolCallId, delta: raw.delta });
  }
  break;
```

---

## 调用关系

```
SSE 帧 ──► parseSseFrame ──► JSON.parse ──► dispatch(raw)
                                              │
                    ┌─────────────────────────┴──────────────────────────┐
                    ▼                                                    ▼
        case 'TOOL_CALL_ARGS'                              case 'TOOL_CALL_END'
                    │                                                    │
     onToolCallArgsEvent({toolCallId, delta})        normalizeToolCallArgs(raw.toolCallArgs)
                    │                                                    │
                    ▼                                                    ▼
              （hook 累积缓冲）                                 onToolCallEndEvent({…, toolCallArgs})
```

---

## 设计要点

1. **归一化放在传输层，不放在 hook**：形态差异（对象 / JSON 字符串）是**后端下发形态**问题，属传输层职责；hook 只应处理「END 优先还是 delta 兜底」的**优先级**问题（步骤 4）。两者的分层边界必须在计划阶段定死，避免解析逻辑散落两处。
2. **不使用 `as unknown as`**：用 `typeof` + `Array.isArray` 守卫收窄；对象返回处用 `as Record<string, unknown>`（`coding-rule.md` 只禁 `as unknown as` / `as any`，项目既有代码同款写法见本文件 `TOOL_CALL_RESULT` 分支）。
3. **解析失败退化为 `{}` 而非抛错**：与既有 `default:` 静默忽略、孤儿事件静默丢弃的容错基调一致；一次 args 解析失败不应中断整条 SSE 流。
4. **`TOOL_CALL_ARGS` 只做转发、不在此拼接**：拼接与解析归 hook（与 `TEXT_MESSAGE_CONTENT` / `REASONING_MESSAGE_CONTENT` 完全对称），传输层保持「事件 → payload」的纯映射职责。
5. **明确它不是主路径**：注释写明「仅兜底」，防止后人误以为 args 靠 delta 拼出来（ADR-005 已论证 delta 分片解析脆弱）。
