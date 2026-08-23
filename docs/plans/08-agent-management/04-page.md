# 步骤 4：pages/agent/index.tsx

> 文件：`src/pages/agent/index.tsx`、`src/pages/agent/index.module.less`
> 依赖：[步骤 1](./01-schemas.md)（类型）、[步骤 3](./03-services.md)（`agentService`）、`components/f-empty`

---

## 目标

完善 agent 管理页：网格（默认）与列表双视图、新增 / 编辑 `Modal` + `Form`、`enabled` 启停（编辑器内 `Switch`）、详情 `Descriptions` 弹窗、删除 `Modal.confirm` 二次确认、空态、分页。参考 MCP / Skill 页实现与布局（ADR-009 §3）。

> ⚠️ 字段边界：openapi `AgentMeta` **不含** `created_at` / `updated_at`（仅 id/tenant_id/owner_user_id/name/description/system_prompt/model/max_turns/max_cost_usd/enabled 十项）。列表 / 表格不得展示时间戳列，时间排序也不可得，避免引用后端不存在的字段。

---

## 模块结构

```
src/
└── pages/agent/
    ├── index.tsx          [改造] 页面组件（React.FC：双视图 + 新增/编辑 Modal+Form + 详情 + 删除 + 启停 + 空态 + 分页）
    └── index.module.less  [新增] 网格卡片与布局样式（复用 mixin，kebab-case 选择器）
```

---

## 核心定义

```tsx
// Agent 管理页：双视图（网格/列表） + 新增/编辑 + 详情 + 删除 + 启停。
// 数据经 agentService（pages 不直接依赖 apis，见架构红线）。决策依据：ADR-009 §3。
import React, { useCallback, useEffect, useState } from 'react';
import { Form, Input, Modal, ... } from '@douyinfe/semi-ui';
import styles from './index.module.less';
import type { AgentApiDTO, CreateAgentRequest, UpdateAgentRequest } from '@/schemas/agent-management';
import { agentService } from '@/services/agent';

const PER_PAGE = 10;
type Mode = 'grid' | 'list';
type EditorState = { visible: boolean; record: AgentApiDTO | null }; // null=新增，非 null=编辑

const AgentPage: React.FC = () => {
  const [mode, setMode] = useState<Mode>('grid');
  const [items, setItems] = useState<AgentApiDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [editor, setEditor] = useState<EditorState>({ visible: false, record: null }); // 新增/编辑共用
  const [detail, setDetail] = useState<AgentApiDTO | null>(null); // 详情弹窗
  // 表单值（新增/编辑共用；字段对齐 Create/UpdateAgentRequest）
  const [form, setForm] = useState<{ name, model, description, system_prompt, max_turns, max_cost_usd, enabled }>(defaultForm());
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // 拉取列表（首屏首页）
  const loadList = useCallback(async (targetPage?: number) => {}, [page]);
  useEffect(() => { void loadList(); }, [loadList]);

  // 打开新增：重置表单（新建不提交 enabled —— openapi CreateAgentRequest 无 enabled 字段）
  const openCreate = useCallback(() => {}, []);
  // 打开编辑：record → form 回填
  const openEdit = useCallback((record: AgentApiDTO) => {}, []);
  // 提交：record ? update(id, form→UpdateAgentRequest) : create(form→CreateAgentRequest)；失败 formError + 弹窗不关
  const handleSubmit = useCallback(async () => {}, [editor, form]);

  // 详情：先即时 setDetail → getById 异步覆盖，失败仅 Toast
  const handleViewDetail = useCallback(async (record: AgentApiDTO) => {}, []);

  // 删除：Modal.confirm → remove → Toast + loadList
  const handleDelete = useCallback((record: AgentApiDTO) => {}, [loadList]);

  return (
    <div className={styles.container}>
      <header>
        Agent-智能体 ｜ 新增按钮 ＋ 租户筛选 Select（外壳）＋ 网格/列表切换
      </header>
      <content>
        {items 空 && !loading ? <FEmpty title="暂无 agent..." />
          : mode === 'grid'
            ? <网格卡片 — name + enabled Tag + model + meta(max_turns/max_cost_usd) + description + 详情/编辑/删除>
            : <Table 列：name/model/enabled(只读Tag)/max_turns/max_cost_usd + 操作(详情/编辑/删除)>}
        {total > PER_PAGE && <Pagination/>}
      </content>

      {/* 新增/编辑共用 Modal+Form：name/model/description/system_prompt 必填，max_turns/max_cost_usd 数字，编辑态追加 enabled Switch */}
      <Modal title={editor.record ? '编辑 Agent' : '新增 Agent'} visible={editor.visible}
             onOk={handleSubmit} confirmLoading={submitting} maskClosable={false}>
        <Form labelPosition="top">
          {formError && <danger>}
          <Form.Field label="名称" required>  <Input>{form.name}</Input>
          <Form.Field label="模型 (provider/model)" required> <Input>{form.model}</Input>
          <Form.Field label="描述" required> <Input>{form.description}</Input>
          <Form.Field label="System Prompt" required> <Input.TextArea rows={4}>{form.system_prompt}</Input.TextArea>
          <Form.Field label="轮次上限(0=无限制)"> <InputNumber>{form.max_turns}</InputNumber>
          <Form.Field label="成本上限(USD,0=无限制)"> <InputNumber>{form.max_cost_usd}</InputNumber>
          {editor.record && <Form.Field label="启用"> <Switch checked={form.enabled}/> </Form.Field>}
        </Form>
      </Modal>

      {/* 详情 Modal：Descriptions（name/model/system_prompt/description/max_turns/max_cost_usd/enabled/tenant_id/owner_user_id） */}
      <Modal title="Agent 详情" visible={!!detail} onCancel={() => setDetail(null)} footer={null}>
        <Descriptions ... />
      </Modal>
    </div>
  );
};

export default AgentPage;
```

---

## 调用关系

```
pages/agent/index.tsx
   ├──► services/agent.ts（list / getById / create / update / remove）
   ├──► schemas/agent-management（AgentApiDTO / CreateAgentRequest / UpdateAgentRequest 类型）
   ├──► components/f-empty（FEmpty 空态）
   └──► Semi-UI（Button / Table / Tag / Modal / Form / Input / InputNumber / Switch / Select /
                  Descriptions / Pagination / Typography / Space / Divider / Toast）
```

---

## 设计要点

1. **双视图外壳 + 网格默认**：与 MCP/Skill 页一致，头部含「新增」按钮 + 「租户筛选 Select（本期不联动）/ 网格/列表」切换外壳；默认网格；两视图数据同源（同 `items`），切换仅展示形态差异（ADR-009 §3）。
2. **新增 / 编辑共用一份 `Modal+Form`**：`editor.record` 为 null 表示新增（提交 `CreateAgentRequest`），非 null 表示编辑（`record` 回填 → 提交 `UpdateAgentRequest`）。字段对齐 openapi：`name`/`model`/`description`/`system_prompt` 必填，`max_turns`/`max_cost_usd` 数字输入（0 = 无限制），编辑态追加 `enabled` `Switch`。
3. **启停经编辑器 `Switch` 提交 update**：agent 无独立 `/enable|disable` 端点（ADR-009 理由#5），`enabled` 是 `UpdateAgentRequest` 唯一启停入口，变更后统一 `PUT /agent/{id}`；列表/卡片侧对 `enabled` 只读 `Tag`（对齐 skill 只读展示，避免高频整行 PUT）。
4. **新增/编辑失败就地反馈**：`create`/`update` 失败捕获 `Error.message` 展示在 `formError`，不假成功、不关闭弹窗、输入保留（对齐 MCP 页 handleCreate，ADR-009）。
5. **详情先即时后刷新**：`handleViewDetail` 先用列表数据 `setDetail` 即时弹出，再 `getById` 异步覆盖为权威详情（含 `tenant_id`/`owner_user_id`/预算/启停），失败仅 `Toast.error` 保留已展示数据（对齐 skill 页，ADR-009 §3）。
6. **删除二次确认 + 服务端权威刷新**：`Modal.confirm` 确认后 `remove`，成功后 `Toast.success` + `loadList()` 刷新（不本地臆删），失败 `Toast.error` 不刷新（对齐 MCP/Skill 页 handleDelete）。
7. **空态用 `FEmpty`**：列表为空且非加载中时展示，避免加载闪烁（对齐既有空态）。
8. **样式走 Semi 设计 token + mixin**：卡片布局复用 skill/mcp 页 `gridContainer`/`gridCard` 思路，颜色用 `var(--semi-color-*)`，kebab-case 选择器（`styles.gridCard` 自动映射）；`.module.less` 遵守 `coding-rule.md` §7。
```