# 步骤 1：删除按类型排序（adapter + hook）

> 依据：[ADR-017 决策 1 / 2 / 3](../../decisions/017-content-item-natural-order.md)

## 目标

移除 `ag-ui-adapter.ts` 的 `CONTENT_ITEM_ORDER` / `sortContentItems` / `withSortedContent`，以及 `use-ag-ui-chat.ts` 中 5 处 `withSortedContent(...)` 包装，使内容项顺序回到「按 id 原位更新 / 未命中追加」的插入序（= 流式事件的到达序）。

## 改动清单

### 1. `src/components/f-ai-chat/ag-ui-adapter.ts`

| 位置 | 改前 | 改后 |
|------|------|------|
| §ContentItem 展示顺序 段落（`CONTENT_ITEM_ORDER` + `sortContentItems` + `withSortedContent`） | 常量 + 2 个函数 | **整段删除** |
| `upsertToolCall`（2 处返回） | `withSortedContent({ ...message, content: X })` | `{ ...message, content: X }` |
| `withToolCallResult` | 同上 | 同上 |
| `upsertReasoningRounds` | 同上 | 同上 |
| `withUpsertArtifact`（2 处返回） | 同上 | 同上 |
| 导出表 | 含 `sortContentItems` / `withSortedContent` | 移除两项 |
| `replaceContentItemById` 文档注释 | 「随后调用方经 `withSortedContent` 保持展示顺序」 | 「未命中则追加到末尾；顺序即插入序（ADR-017）」 |

### 2. `src/components/f-ai-chat/use-ag-ui-chat.ts`

- 从 `./ag-ui-adapter` 的 import 列表中删除 `withSortedContent`；
- 5 处调用改为纯对象展开，共 3 类：
  1. `RUN_FINISHED` interrupt 分支追加 ask_user：`{ ...m, content: [...content, ...askUserMsgs] }`；
  2. `TEXT_MESSAGE_STARTED` / `CONTENT` / `END`：`replaceContentItemById(...)` 结果不再外包一层；
  3. `TOOL_CALL_RESULT` 回填：`{ ...m, content: contentItems }`。

## 不变量（改动后必须成立）

1. **按 id 幂等**：同 `id` 的内容项命中即原位替换，不移动下标；未命中才追加到末尾。
2. **两条通道一致**：流式 = 事件到达序；历史 = 后端块序。
3. **artifact 每消息至多一项**：改为自然序后仍由 `withUpsertArtifact` 的「找首个 artifact 项 → 命中合并 / 未命中追加条目」保证。
4. **reasoning 各轮独立成项**：`upsertReasoningRounds` 仍按 `reasoningMessageId` 原位更新，新增轮次追加到末尾。

## 验证

```bash
npx tsc -b
npx vitest run src/test/component/f-ai-chat/ag-ui-adapter.test.ts \
               src/test/component/f-ai-chat/use-ag-ui-chat.test.ts \
               src/test/component/f-ai-chat/f-ai-chat.test.tsx
```

- 类型检查零错误；
- 上述测试全绿（其中 `ag-ui-adapter.test.ts` 的排序断言在步骤 2 改写）。
