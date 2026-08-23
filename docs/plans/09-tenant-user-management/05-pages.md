# 步骤 5：租户管理页 + 用户管理页

> 文件：`src/pages/tenant/index.tsx`、`src/pages/tenant/index.module.less`（新增）
> `src/pages/user/index.tsx`（改写占位）、`src/pages/user/index.module.less`（新增）
> 依赖：[03-services](./03-services.md)、[04-f-status-tag](./04-f-status-tag.md)

---

## 目标

落地两个「列表为主」的单视图管理页（不引入网格/列表切换，见 ADR-010 §4）：分页列表、新增/编辑共用 Modal+Form、删除二次确认、空态、错误 Toast。租户页仅 `super_admin` 可见可操作；用户页 `super_admin` + `tenant_admin`。

---

## 模块结构

```
src/pages/
├── tenant/
│   ├── index.tsx           新增
│   └── index.module.less   新增
└── user/
    ├── index.tsx           改写（现为 `<Typography.Title>用户</Title>` 占位）
    └── index.module.less   新增
```

---

## 核心定义

两页共用同一页面骨架（对齐 mcp/agent 的 `container/header/content` 壳），less 结构一致。

### `index.module.less`（两页相同，kebab-case 类名）

```less
@import '@/assets/style/mixin.less';

.container { .full(); .grid-box(auto 1fr, 1fr, var(--spacing-medium), 0); }
.header   { .f-card(); .grid-child-row(1, 2); width: 100%; .flex-row-space(); padding: 8px 16px; }
.content  { .grid-child-row(2, 3); width: 100%; display: flex; flex-direction: column; gap: var(--spacing-small); }
.list-container { .f-card(); padding: 16px; .full(); }
```

### `src/pages/tenant/index.tsx`

```typescript
import { useCallback, useEffect, useState } from 'react';
import { Button, Divider, Form, Modal, Pagination, Select, Space, Table, Toast, Typography } from '@douyinfe/semi-ui';
import { IconPlus } from '@douyinfe/semi-icons';
import { tenantService } from '@/services/tenant';
import type { TenantApiDTO, CreateTenantRequest, UpdateTenantRequest } from '@/schemas/tenant';
import FStatusTag from '@/components/f-status-tag';
import { FEmpty } from '@/components/f-empty';
import styles from './index.module.less';

const PER_PAGE = 10;

/** 表单值：新增/编辑共用 */
interface TenantFormValues { name: string; status: string; }

/** record → 表单初值（编辑回填） */
function formFromRecord(record: TenantApiDTO): TenantFormValues { return { name: record.name, status: record.status }; }

/** int64 epoch(秒) → 可读日期 */
function formatTs(ts: number): string { return new Date(ts * 1000).toLocaleString(); }

const TenantPage: React.FC = () => {
  const [items, setItems] = useState<TenantApiDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [editor, setEditor] = useState<{ visible: boolean; record: TenantApiDTO | null }>({ visible: false, record: null });
  const [submitting, setSubmitting] = useState(false);

  const loadList = useCallback(async (targetPage?: number) => {
    const p = targetPage ?? page;
    setLoading(true);
    try {
      const res = await tenantService.list({ page: p, per_page: PER_PAGE });
      setItems(res.items); setTotal(res.total);
    } catch (err) { Toast.error(err instanceof Error ? err.message : '加载列表失败'); }
    finally { setLoading(false); }
  }, [page]);

  useEffect(() => { const t = window.setTimeout(() => { void loadList(); }, 0); return () => window.clearTimeout(t); }, [loadList]);

  const openCreate = () => { setEditor({ visible: true, record: null }); setFormKey(k => k + 1); };
  const openEdit   = (record: TenantApiDTO) => { setEditor({ visible: true, record }); setFormKey(k => k + 1); };

  // 提交：record ? update : create；失败 Toast 且弹窗不关（输入保留）
  const handleSubmit = async (values: TenantFormValues) => {
    setSubmitting(true);
    try {
      if (editor.record) {
        const payload: UpdateTenantRequest = { name: values.name, status: values.status };
        await tenantService.update(editor.record.id, payload);
        Toast.success('租户更新成功');
      } else {
        const payload: CreateTenantRequest = { name: values.name, status: values.status };
        await tenantService.create(payload);
        Toast.success('租户创建成功');
      }
      setEditor({ visible: false, record: null }); setPage(1); await loadList(1);
    } catch (err) { Toast.error(err instanceof Error ? err.message : '提交失败'); }
    finally { setSubmitting(false); }
  };

  const handleDelete = useCallback((record: TenantApiDTO) => {
    Modal.confirm({ title: '删除确认',
      content: `确定要删除租户「${record.name}」吗？删除后其下归属将受影响，且不可恢复。`,
      onOk: async () => { try { await tenantService.remove(record.id); Toast.success('已删除'); await loadList(); }
        catch (err) { Toast.error(err instanceof Error ? err.message : '删除失败'); } } });
  }, [loadList]);

  const cols = [
    { title: '名称', dataIndex: 'name' },
    { title: '状态', dataIndex: 'status', width: 100,
      render: (_: string, r: TenantApiDTO) => <FStatusTag value={r.status} /> },
    { title: '创建时间', dataIndex: 'created_at', width: 180,
      render: (_: number, r: TenantApiDTO) => formatTs(r.created_at) },
    { title: '操作', dataIndex: 'op', width: 140,
      render: (_: string, r: TenantApiDTO) => (
        <Space>
          <Button size="small" theme="borderless" onClick={() => openEdit(r)}>编辑</Button>
          <Button size="small" type="danger" theme="borderless" onClick={() => handleDelete(r)}>删除</Button>
        </Space>
      ) },
  ];

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <Typography.Title heading={5}>租户管理</Typography.Title>
        <Space>
          <Button size="small" icon={<IconPlus size="small" />} onClick={openCreate}>新增</Button>
        </Space>
      </div>

      <div className={styles.content}>
        {items.length === 0 && !loading ? (
          <div className={styles.listContainer}><FEmpty title="暂无租户。点击「新增」创建第一个租户" /></div>
        ) : (
          <div className={styles.listContainer}>
            <Table<TenantApiDTO> columns={cols} dataSource={items} rowKey="id" loading={loading} pagination={false} />
          </div>
        )}
        {total > PER_PAGE && <Pagination total={total} pageSize={PER_PAGE} currentPage={page} onPageChange={(p) => setPage(p)} />}
      </div>

      <Modal key={formKey} title={editor.record ? `编辑租户 - ${editor.record.name}` : '新增租户'}
        visible={editor.visible} onCancel={() => setEditor({ visible: false, record: null })}
        footer={null} maskClosable={false} width={440}>
        <Form<TenantFormValues> onSubmit={(v) => void handleSubmit(v)} labelPosition="left"
          initValues={editor.record ? formFromRecord(editor.record) : { name: '', status: 'active' }}>
          <Form.Input field="name" label="名称" rules={[{ required: true, message: '请输入租户名' }]} showClear />
          <Form.Select field="status" label="状态" style={{ width: '100%' }}
            optionList={[
              { value: 'active', label: '生效中' },
              { value: 'inactive', label: '已停用' },
              { value: 'suspended', label: '已冻结' },
            ]} />
          <div style={{ textAlign: 'right', marginTop: 16 }}>
            <Button theme="borderless" onClick={() => setEditor({ visible: false, record: null })}>取消</Button>
            <Button htmlType="submit" theme="solid" loading={submitting} style={{ marginLeft: 8 }}>确定</Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};

export default TenantPage;
```

### `src/pages/user/index.tsx`

结构与租户页一致，差异点：标题「用户管理」、列更多（`username`/`display_name`/`role`(角色 Tag)/`status`(状态 Tag)/`created_at`）、表单纯字段更丰富（新增必填 `username`/`password`/`role`/`status`；编辑时 `password` 可留空即不改、`role` 可改）。

```typescript
// 差异点：role 列用注入的角色映射
import { ROLE_LABELS } from '@/schemas/user';
import type { UserRole } from '@/schemas/user';

const roleMapper = (role: string): { text: string; color: 'red' | 'blue' | 'green' | 'grey' } => {
  switch (role as UserRole) {
    case 'super_admin':  return { text: ROLE_LABELS.super_admin,  color: 'red' };
    case 'tenant_admin': return { text: ROLE_LABELS.tenant_admin, color: 'blue' };
    case 'user':         return { text: ROLE_LABELS.user,         color: 'green' };
    default:             return { text: role,                     color: 'grey' };
  }
};

interface UserFormValues { username: string; password: string; role: UserRole; status: string; display_name: string; email: string; phone: string; }

function emptyUserForm(): UserFormValues {
  return { username: '', password: '', role: 'user', status: 'active', display_name: '', email: '', phone: '' };
}
function formFromUserRecord(record: UserApiDTO): UserFormValues {
  return { username: record.username, password: '', role: record.role, status: record.status,
           display_name: record.display_name ?? '', email: record.email ?? '', phone: record.phone ?? '' };
}

// 提交：编辑态 password 为空则不并入 payload（不改密）
const handleSubmit = async (values: UserFormValues) => {
  if (editor.record) {
    const payload: UpdateUserRequest = {
      display_name: values.display_name || null,
      email: values.email || null,
      phone: values.phone || null,
      role: values.role,
      status: values.status,
      ...(values.password ? { password: values.password } : {}),   // 留空不改密
    };
    await userService.update(editor.record.id, payload);
  } else {
    const payload: CreateUserRequest = {
      username: values.username, password: values.password, role: values.role, status: values.status,
      display_name: values.display_name || null, email: values.email || null, phone: values.phone || null,
    };
    await userService.create(payload);
  }
  // 成功 Toast / 关闭 / 刷新；失败 Toast 不关弹窗
};

// 用户表单（新增）字段：
//   username   Form.Input required
//   password   Form.Input mode="password" required（新增）；编辑置 extraText「留空则不修改密码」
//   role       Form.Select optionList=[super_admin 超级管理员 / tenant_admin 租户管理员 / user 普通用户]
//   status     Form.Select optionList 同租户页
//   display_name / email / phone   Form.Input 可空
// 列：username / display_name / role(FStatusTag roleMapper) / status(FStatusTag 默认) / created_at / 操作(编辑/删除)
```

---

## 调用关系

```
TenantPage ─> tenantService ─> apis/base.http      FStatusTag(value=status)
UserPage   ─> userService   ─> apis/base.http      FStatusTag(value=status) + FStatusTag(value=role, map=roleMapper)
```

---

## 设计要点

1. **单视图列表为主**：ADR-010 §4 明确撤去 mcp/agent 的网格/列表切换，租户/用户是纯 CRUD 表，仅保留列表态，复用两页一致的 `list-container` + `Table` 壳。
2. **新增/编辑共用一套 Modal+Form**：`editor.record` 判定走 create 或 update，`formKey` 自增强制重挂清空上次输入（齐 mcp/agent）。编辑态通过 `initValues` 回填。
3. **错误不假成功**：创建/更新/删除失败均 Toast 后端错误、弹窗不关、输入保留；成功才关闭并刷新（刷新后重置到 page 1）。
4. **删除二次确认且提示不可恢复**：租户删除会波及归属数据，文案明示影响面（ADR-010 负面后果缓解）。
5. **角色/状态渲染统一走 `f-status-tag`**：角色注入 `roleMapper`（依赖 `ROLE_LABELS` 中文），状态用默认映射；文案不散落到页面多处。
6. **`created_at` 页面局部格式化**：`formatTs` 将 int64 秒转可读时间（服务层保持裸数字，展示格式化归页面职责，满足「services 不做格式化」约束）。
7. **改密语义**：编辑态 `password` 留空即不改密、不并入 payload；传值才提交——对齐 openapi `UpdateUserRequest.password` 可空语义，避免误改密。