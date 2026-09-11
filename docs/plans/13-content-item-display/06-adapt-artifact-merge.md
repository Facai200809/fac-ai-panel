# 步骤 6：历史通道 artifact 按 path 合并

> 文件：`src/pages/chat/adapt-messages.ts`
> 依赖：无（可并行）

---

## 目标

把历史通道「每个 `artifact` 块一项」改为「每条消息（batch）一项、按 `path` 合并进 `artifacts[]`」，与流式通道 `withUpsertArtifact` 的粒度对齐（ADR-016 决策 3）。

---

## 模块结构

```
src/pages/chat/
└── adapt-messages.ts    # 新增 1 个 batch 级引用变量 + 改造 artifact 分支 + 2 处重置点
```

---

## 核心定义

```ts
let currentBatch: { key: string | number; items: AdaptedContentItem[]; createdAt: number } | null = null;

/**
 * 当前 batch 已建出的 artifact 内容项（对象引用）。
 * 与 currentBatch 同生命周期：flushBatch 时一并置 null，
 * 使「每条消息至多一个 artifact 项」——与流式 withUpsertArtifact 的路径查找结果一致。
 */
let currentArtifactItem: AdaptedContentItem | null = null;

// artifact 分支
} else if (block.type === 'artifact') {
  if (!currentArtifactItem || !currentBatch) {
    currentArtifactItem = { type: 'artifact', artifacts: [] };
    currentBatch?.items.push(currentArtifactItem);
  }
  const list = currentArtifactItem.artifacts ?? [];
  const hit = list.findIndex((a) => a.path === block.path);
  if (hit === -1) {
    // 未命中：追加新条目（suffix / size 缺省则不写入字段，保持与既有实现的字段取舍一致）
    list.push(buildArtifactEntry(block));
  } else {
    // 命中：仅更新 size（path / suffix 取首次值），对齐 withUpsertArtifact 的合并语义
    ...
  }
}
```

辅助：`buildArtifactEntry(block)` —— 由「构造单条 `Artifact`」的既有内联逻辑抽出（`suffix` / `size` 缺失时不写字段）。

---

## 调用关系

```
ordered: MessageRecord[]
   │
   ├─ role==='user'  → flushBatch()（同时 currentArtifactItem = null）
   │
   └─ batchKey 变化  → flushBatch() → 新建 currentBatch + currentArtifactItem = null
        │
        └─ block.type==='artifact'
             ├─ 本条消息还没有 artifact 项 → 建 { artifacts: [] } 并 push
             └─ 有 → 按 path 命中则更新 size，未命中则 push
```

---

## 设计要点

1. **必须是「每 batch 一项」而不是「每次 artifact 块一项」**：流式通道 `withUpsertArtifact` 是「在消息 content 里找**第一个** artifact 项并合并」，即粒度 = 消息。历史通道的粒度只有对齐到 batch（= 一条 Semi Message），两条通道渲染出的卡片数才会一致——这正是 ADR-016 要解决的「终态刷新卡片数突变」。
2. **与 spec 原意一致，不是新发明**：`spec/chat.md:140` 本就要求 `artifact → 同 batch 聚合为一个 { type:'artifact', paths }`，代码漂移成了「每块一项」。本次是回归 spec 意图，仅把属性名统一为代码在用的 `artifacts`（数组元素为 `{ path, suffix?, size }`）。
3. **用对象引用而非查表**：与上游 `toolById` 跨 batch 共享引用的既有手法一致，直接持有引用就地改数组，避免每块都扫描 `items`。
4. **重置点必须与 `flushBatch` 同步**：漏掉任一重置点都会导致「跨 batch 把两条消息的产物塞进同一项」，且这种 bug 在单 batch 夹具下测不出来——计划阶段先把它列为必须覆盖的用例（见步骤 7）。
5. **不越界改排序**：本文件「保留后端块顺序」的既有口径**不动**（ADR-016 已把排序口径列为遗留问题，另立 ADR）。artifact 项的位置仍是该 batch 内**首个** artifact 块的位置。
6. **不得破坏跨 batch `tool_result` 回填**：`toolById` 共享引用机制本步骤不涉及，但改动集中在同一函数内，编码后必须回归 `adapt-messages-cross-batch.test.ts`。
