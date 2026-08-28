# 步骤 4：「模型管理」页（Provider sidebar + Model 网格卡片）

> 文件：`src/pages/model/index.tsx`、`src/pages/model/index.module.less`
> 依赖：[步骤 3](./03-services.md)

## 目标

实现 super_admin「模型管理」单页：左 40% Provider 窄列表（形似 sidebar）+ 右 60% Model 网格卡片列表，选中左侧 Provider 联动刷新右侧其模型。覆盖 Provider CRUD（含 api-key）、Model CRUD（含设全局默认兜底）。

## 模块结构

```
src/pages/model/
├── index.tsx            ← 页面主体：左右联动 + 两套 Modal 表单 + 删除确认 + 空态
└── index.module.less    ← 左右分栏 + 左侧 provider 项 + 右侧网格卡片样式
```

## 布局结构（less 伪代码）

```less
// index.module.less（import '@/assets/style/mixin.less'）
.container { .full(); display:flex; flex-direction:column; gap: var(--spacing-medium); }
.header   { .f-card(); .flex-row-space(); padding: 8px 16px; }        // 顶部标题「模型管理」+ 右侧操作
.body     { display:flex; gap: var(--spacing-medium); flex:1; min-height:0; }  // 左右分栏

.provider-pane {           // 左 40%
  .f-card(); width: 40%; display:flex; flex-direction:column; min-width: 280px;
  .provider-list { flex:1; overflow:auto; display:flex; flex-direction:column; gap: 8px; }
  .provider-item {         // 形似 sidebar 的窄列表项
    display:flex; justify-content:space-between; align-items:center;
    padding: 8px 10px; border-radius: 6px; cursor:pointer;
    &:hover { background: var(--semi-color-fill-0); }
    &.active { background: var(--semi-color-primary-light-default); } // 选中高亮
  }
}

.model-pane {              // 右 60%
  .f-card(); flex:1; display:flex; flex-direction:column; min-width: 0;
  .grid-container { display:grid; grid-template-columns: repeat(auto-fill, 240px); gap: var(--spacing-medium); align-content:start; }
  .grid-card { .f-card(); padding: var(--spacing-medium); display:flex; flex-direction:column; gap: 8px; }
}
```

## 页面状态与交互（组件伪代码）

```tsx
// src/pages/model/index.tsx
const PER_PAGE = 30;

interface ProviderFormValues { name: string; base_url: string; provider: string; api_key: string; }
interface ModelFormValues  { model_name: string; provider_id: string; }

const ModelManagePage: React.FC = () => {
  // ── Provider 状态 ──
  const [providers, setProviders] = useState<ProviderApiDTO[]>([]);
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null); // 默认选中首个
  const [provLoading, setProvLoading] = useState(false);
  // ── 右侧 Model 状态 ──
  const [models, setModels] = useState<ModelApiDTO[]>([]);
  const [modelLoading, setModelLoading] = useState(false);
  // ── 表单弹窗状态（provider / model 各一套，参照 tenant 页 editor 结构）──
  const [provEditor, setProvEditor] = useState<{ visible: boolean; record: ProviderApiDTO | null }>(...);
  const [modelEditor, setModelEditor] = useState<{ visible: boolean; record: ModelApiDTO | null }>(...);
  const [submitting, setSubmitting] = useState(false);

  // loadProviders：拉 /llm/providers；成功后若无选中项则选中首个 providerId
  // useEffect(() => { const t = setTimeout(() => void loadProviders(), 0); return () => clearTimeout(t); }, [])

  // 选中 provider 变化 → loadModels(selectedProviderId)：拉 /llm/models（本页简化：一次拉全量做前端联动，
  //  或按列表分页；考虑 provider 模型通常有限，用较大 per_page 一次拉取并按 provider_id 前端聚合）

  handleProviderSubmit(vals): record ? update : create（api_key 仅创建/重加密时提交）
  handleProviderDelete(record): Modal.confirm，二次确认提示「需先处理其下模型」后 remove + 刷新；若删的是选中项则清空选中
  handleModelSubmit(vals): 新增时 provider_id 固定 = 当前选中 providerId；编辑时携带 id
  handleModelDelete(record): 二次确认 → remove → 刷新
  handleSetDefault(record): modelService.setDefault(id) → 刷新右侧（is_default 更新，原默认提 being 清除）

  const providerCols / providerItem = 左栏列表项（name + provider + 编辑/删除 button 内联）
  const modelGrid    = 右栏网格卡片（model_name + provider 名(来自选中项) + is_default Tag + 设默认/编辑/删除）
}
```

## 调用关系

```
ModelManagePage
 ├─► providerService.list/create/update/remove
 ├─► modelService.list/create/update/remove/setDefault
 └─► 选中 providerId ──► loadModels(provider_id) ──► modelService.list
```

## 设计要点

1. **左右联动**：右侧模型严格限定为「当前选中 Provider」，模型卡片顶部的 provider 名直接取左栏选中项（`ModelApiDTO` 无 provider 名，无需额外合并），避免多余请求与映射。
2. **默认选中**：加载 provider 后若无选中项，默认选首个，保证右侧非空；空 provider 时右侧展示空态引导先新增提供方。
3. **provider 删除连带约束**：删除确认弹窗明示「若该提供方仍有模型，请先删除/迁移模型」，后端软删事务兜底。
4. **api_key 表单**：创建必填；编辑回显留空（`extraText` 提示「留空表示不变更密钥」），仅用户重新输入时才走重加密（对齐 mcp auth_secret 交互）。
5. **设默认兜底**：`handleSetDefault` 成功后刷新右侧，重点让 `is_default` 标记在卡片位移、原默认取消兜底由后端事务完成。
6. **分页策略**：provider 与 model 各用较大 `per_page`（如 30）一次拉取，前端做「选中联动 + 卡片网格」；项目管理页分页范式仍保留当数据量超门限时接 `Pagination`（本步骤以「一次拉取+前端联动」为主，避免复杂双分页联动）。
7. **组件复用**：右侧网格卡片/空态复用 `FStatusTag`（is_default 用 Tag 或自绘文本）、`FEmpty`、mcp 页 `grid-container`/`grid-card` 样式思路（本页内联 less 私有实现，不复制 mcp 组件）。