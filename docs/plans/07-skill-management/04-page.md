# 步骤 4：pages/skill/index.tsx

> 文件：`src/pages/skill/index.tsx`、`src/pages/skill/index.module.less`
> 依赖：[步骤 1](./01-schemas.md)（`SkillApiDTO` / `SkillTrust`）、[步骤 3](./03-services.md)（`skillService`）、`components/f-empty`

---

## 目标

完善 skill 管理页：网格（默认）与列表双视图、`FEmpty` 空态、详情 `Modal`（`Descriptions`）、删除 `Modal.confirm` 二次确认、分页。参考 MCP 页实现与布局（ADR-008 §3）。

---

## 模块结构

```
src/
└── pages/skill/
    ├── index.tsx          [改造] 页面组件（React.FC，网格/列表切换 + 详情 + 删除）
    └── index.module.less  [新增] 网格卡片与布局样式（复用 mixin，kebab-case 选择器）
```

---

## 核心定义

```tsx
const PER_PAGE = 10;

/** 信任级别 → Tag 颜色（收窄为字面量联合以匹配 Semi TagColor） */
function trustColor(trust: SkillTrust): 'green' | 'red' | 'blue' | 'grey' {
  // trusted → green，untrusted → red，默认 → blue
}

/** 时间戳 → 本地日期字符串 */
function formatTime(ts: number): string {}

const SkillPage: React.FC = () => {
  const [mode, setMode] = useState('grid');          // 视图切换外壳
  const [items, setItems] = useState<SkillApiDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<SkillApiDTO | null>(null); // 详情弹窗

  const loadList = useCallback(async (targetPage?: number) => {}, [page]);
  useEffect(() => { void loadList(); }, [loadList]);

  const handleViewDetail = useCallback(async (record) => {
    // setDetail 列表数据即时展示 → getById 异步覆盖，失败 Toast
  }, []);

  const handleDelete = useCallback((record) => {
    // Modal.confirm → remove(id) → Toast + 刷新列表，失败 Toast
  }, [loadList]);

  return (
    <div className={styles.container}>
      <header> Skill-技能 ｜ 租户筛选 Select（外壳）＋ 网格/列表切换 </header>
      <content>
        {items 空 && !loading ? <FEmpty title="暂无 skill..." />
          : mode === 'grid' ? <网格卡片>
              // 卡片：name + trust/enabled Tag + meta(version/author/source) + description + 查看详情/删除
            : <Table 列：name/version/author/source/trust/enabled/created_at + 操作(查看详情/删除)>}
        {total > PER_PAGE && <Pagination/>}
      </content>
      <Modal 详情 Descriptions（name/version/author/source/trust/enabled/description/created/updated）/>
    </div>
  );
};

export default SkillPage;
```

---

## 调用关系

```
pages/skill/index.tsx
   ├──► services/skill.ts（list / getById / remove）
   ├──► schemas/skill（SkillApiDTO / SkillTrust 类型）
   ├──► components/f-empty（FEmpty 空态）
   └──► Semi-UI（Button / Table / Tag / Modal / Descriptions / Pagination / Select / Toast / Typography / Space / Divider）
```

---

## 设计要点

1. **无「新增/启停」按钮**：skill 无 create/enable 端点，`enabled` 仅只读 Tag，不做可交互 Switch，避免与后端不一致的假交互（ADR-008 §1）。
2. **网格为默认视图**：与 MCP 页一致，头部保留租户筛选外壳与网格/列表切换；本期两种视图数据同源（同 `items`），切换仅展示形态差异。
3. **详情先即时后刷新**：`handleViewDetail` 先用列表数据 `setDetail` 即时弹出，再 `getById` 异步覆盖为权威详情，失败仅 Toast（保留列表数据展示）。
4. **删除二次确认 + 服务端权威刷新**：`Modal.confirm` 确认后 `remove`，成功后刷新列表（不本地臆删），失败 Toast（对齐 MCP 页 handleDelete）。
5. **空态用 `FEmpty`**：列表为空且非加载中时展示，避免加载闪烁（`loading` 先置 true）。
6. **样式走 Semi 设计 token + mixin**：卡片布局复用 MCP 页 `gridContainer`/`gridCard` 思路，颜色用 `var(--semi-color-*)`，kebab-case 选择器（`styles.gridCard` 自动映射）。