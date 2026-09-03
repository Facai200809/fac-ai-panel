# 014-会话身份三态合一

- 状态：Accepted
- 日期：2026-09-03

## 背景与问题

对话页的「当前会话身份」此前由三份状态副本各自维护、需要手动同步：

- `store.activeConversationId`：会话列表高亮用；
- `store.chatKey`：对话区挂载（FAiChat `key` 重挂载）用；
- `agent.threadId`：ChatAgent 内部线程 id，经 `useMemo` 在 `chatKey` 变化时重建 agent 写入。

三份副本由不同链路写入，非原子更新，一旦出现时序错位即产生互斥竞态，表现为三类偶发 bug：

1. **闪烁**：新会话首条消息结束时闪一帧草稿空态（`activeConversationId` 被置 null 又置回）。
2. **首聊结束跳回草稿卡死**：run 结束后对话区落回草稿，但列表高亮仍在最新会话（对话区挂载态与高亮态分裂）。
3. **点了新会话仍在老会话聊天**：点击「新会话」草稿页出现但 `activeConversationId` 未置 null，`create` 未触发，消息仍落在旧会话。

三态均来源于同一语义（「当前是哪个会话」），多副本是维护地狱与 bug 温床。

## 决策

合并为**单一 `conversationId` 状态**作为会话身份唯一来源（null = 草稿态），并将 agent 从「随会话重建」改为「稳定实例 + attach 切换」：

- **store**：`activeConversationId` + `chatKey` 合并为 `conversationId`；`selectConversation` / `createConversation` / `registerConversation` / `refreshMessages` / `deleteConversation` 全部改用单一状态。
- **agent**：`ChatAgentSurface` 新增 `attach(conversationId)`，`threadId` 由 attach 维护（不再依赖构造函数时期会话）；agent 实例经 `useMemo` 稳定化（不依赖 `conversationId`）。
- **组件**：FAiChat 新增受控 `conversationId` prop，`use-ag-ui-chat` 以 effect 监听其变化驱动 `agent.attach` 与内部画布重置，替代原 `key={chatKey}` 重挂载方案。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
|------|------|------|----------|
| 三态合一（`conversationId` 单一来源 + agent.attach） | 会话身份唯一、无同步竞态；agent 实例稳定，草稿确认不重挂载 | 需一次链路重构（store/agent/组件/pages/测试） | ✅ |
| 保留多副本并加强同步 | 改动小 | 无法根治互斥竞态，维护地狱依旧 | ❌ |
| 每次会话切换重建整个 FAiChat 子树（保持 key 方案） | 思路简单 | 重挂载重置滚动与状态、草稿首轮流式易被切断 | ❌ |

## 理由

1. 会话身份本质是**单一语义**，多副本违背单一事实来源；合一后不再存在互相覆盖的空间。
2. “草稿确认”（惰性建会话 null→id）与“真实切换”（id↔id′ / id→null）行为不同，需区分：
   - 草稿确认不重置内部画布，保住正在流式的首条内容（根治闪烁 bug1）；
   - 真实切换才重置画布与 run 状态（保证切换干净）。
   用 `mountedConvRef` 记录上次挂接 id 即可精确区分二者。
3. agent 稳定实例 + `attach` 使通道生命周期与 `conversationId` 强一致，避免 `useMemo` 重建二度引入状态错位（根治 bug2/bug3 的分裂态）。
4. `syncedMessages` 防空覆盖守卫（非空才整体替换）保留：终态刷新读到空历史时不得把已流式内容覆盖成空。

## 正面后果

- 会话身份全局唯一，三类偶发竞态从结构上消除。
- agent 不再因会话变化重建，通道打开/关闭收敛到 `attach` 单一入口。
- 代码中 `activeConversationId` / `chatKey` 全部移除，删除了 `key` 重挂载依赖。

## 负面后果与缓解

- 组件从「key 驱动重挂载」改为「受控 conversationId 驱动重置」，需保证内部状态（chats/steps/refs/runState）在真实切换时完整重置 → 用 effect 在会话身份变化时统一重置内部画布与运行 refs。
- 单测原有的「chatKey 保持 null 不重挂载」分裂态断言不再适用 → 改写为断言 `conversationId` 指向新会话、messages 保留。

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-09-03 | 初次建档 |