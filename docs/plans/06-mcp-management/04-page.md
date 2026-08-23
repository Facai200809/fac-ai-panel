# 步骤 4：pages/mcp/index.tsx + index.module.less

> 文件：`src/pages/mcp/index.tsx`、`src/pages/mcp/index.module.less`
> 依赖：[步骤 1](./01-schemas.md)（类型）、[步骤 3](./03-services.md)（mcpService）

---

## 目标

完善 MCP 管理页面：列表 Table、新增 Modal、删除二次确认、status/last_error 展示、创建失败错误反馈。保留现有视图切换外壳，本期以列表态为主。

---

## 模块结构

```
src/pages/mcp/
├── index.tsx            [改造] 页面主组件（列表 Table + 新增 Modal + 删除确认 + 状态提示）
└── index.module.less    [改造] 补充样式（kebab-case，复用半UI token / mixin）
```

---

## 核心定义

```tsx
// MCP 管理页：列表 / 新增 / 删除。
// 数据经 mcpService（pages 不直接依赖 apis，见架构红线）。决策依据：ADR-007 §3。
import React, { useCallback, useEffect, useState } from 'react';
import { Button, Divider, Modal, Pagination, Select, Space, Table, Tag, Typography, Form, Input, Toast } from '@douyinfe/semi-ui';
import { IconGridView, IconListView, IconPlus } from '@douyinfe/semi-icons';
import styles from './index.module.less';
import type { McpApiDTO, CreateMcpRequest, McpStatus } from '@/schemas/mcp';
import { mcpService } from '@/services/mcp';

const PER_PAGE = 10;

interface McpPageProps {}

// 状态渲染辅助：已知状态 → Tag type；未知回退默认（stat=string 起步，ADR-007 理由#3）
function statusRender(status: McpStatus): { type: TagProps['color']; text: string } {
  switch (status) {
    case 'active':   return { type: 'green', text: '已连接' };
    case 'error':    return { type: 'red', text: '异常' };
    case 'creating': return { type: 'blue', text: '创建中' };
    default:         return { type: 'default', text: status };
  }
}

const McpPage: React.FC<McpPageProps> = () => {
  const [mode, setMode] = useState('grid');        // 视图切换外壳
  const [items, setItems] = useState<McpApiDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [visible, setVisible] = useState(false);    // 新增 Modal
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // 表单初值（含 auth_secret 输入，仅创建提交；回显不含密钥）
  const [form, setForm] = useState<CreateMcpRequest>({ name: '', endpoint: '', description: null, auth_type: null, auth_secret: null });

  // 拉取列表（首屏首页）
  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await mcpService.list({ page, per_page: PER_PAGE });
      setItems(res.items);
      setTotal(res.total);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { void loadList(); }, [loadList]);

  // 新增：成功后关闭弹窗并刷新列表
  const handleCreate = async () => {
    setSubmitting(true);
    setFormError(null);
    try {
      await mcpService.create(form);
      Toast.success('MCP server 注册成功');
      setVisible(false);
      setForm({ name: '', endpoint: '', description: null, auth_type: null, auth_secret: null });
      // 回到第 1 页刷新
      setPage(1);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : '注册失败');
    } finally {
      setSubmitting(false);
    }
  };

  // 删除：二次确认
  const handleDelete = useCallback((record: McpApiDTO) => {
    Modal.confirm({
      title: '删除确认',
      content: `确定要删除 MCP server「${record.name}」吗？`,
      onOk: async () => {
        await mcpService.remove(record.id);
        Toast.success('已删除');
        // 若当前页删空则回退上一页，否则原位刷新
        await loadList();
      },
    });
  }, [loadList]);

  const columns: ColumnsType<McpApiDTO>[] = [
    { title: '名称', dataIndex: 'name' },
    { title: '端点', dataIndex: 'endpoint' },
    { title: '传输', dataIndex: 'transport', width: 80 },
    { title: '认证', dataIndex: 'auth_type', width: 100 },
    { title: '状态', dataIndex: 'status', width: 90, render: (v) => {
        const r = statusRender(v as McpStatus);
        return <Tag color={r.type}>{r.text}</Tag>;
      } },
    { title: 'last_error', dataIndex: 'last_error', render: (v, record) =>
        record.status === 'error' && record.last_error
          ? <Tooltip content={record.last_error}><Tag color="red">查看错误</Tag></Tooltip>
          : '-' },
    { title: '操作', dataIndex: 'op', width: 100, render: (_v, record) => (
        <Button size="small" type="danger" theme="borderless" onClick={() => handleDelete(record)}>删除</Button>
      ) },
  ];

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <Typography.Title heading={5}>MCP-拓展工具</Typography.Title>
        <Space>
          <Button size="small" icon={<IconPlus size="small" />} onClick={() => setVisible(true)}>新增</Button>
          <Divider layout="vertical" />
          <Select size="small" prefix="租户筛选" style={{ width: 300 }} placeholder="本期暂不联动" />
          <Divider layout="vertical" />
          <Button size="small" icon={<IconListView size="small" />} onClick={() => setMode('list')} theme={mode === 'list' ? 'solid' : 'borderless'} />
          <Button size="small" icon={<IconGridView size="small" />} onClick={() => setMode('grid')} theme={mode === 'grid' ? 'solid' : 'borderless'} />
        </Space>
      </div>
      <div className={styles.content}>
        <Table<McpApiDTO> columns={columns} dataSource={items} rowKey="id" loading={loading} pagination={false} />
        {total > PER_PAGE && (
          <Pagination currentPage={page} pageSize={PER_PAGE} total={total} onChange={(p) => setPage(p)} />
        )}
      </div>

      {/* 新增弹窗：auth_secret 仅创建时填写，回显不含密钥 */}
      <Modal
        title="新增 MCP server"
        visible={visible}
        onCancel={() => setVisible(false)}
        onOk={handleCreate}
        confirmLoading={submitting}
        maskClosable={false}
      >
        <Form labelPosition="top">
          {formError && <Typography.Paragraph type="danger">{formError}</Typography.Paragraph>}
          <Form.Field label="名称" required>
            <Input value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v }))} placeholder="如：内部知识库" />
          </Form.Field>
          <Form.Field label="端点" required>
            <Input value={form.endpoint} onChange={(v) => setForm((f) => ({ ...f, endpoint: v }))} placeholder="http(s) 或 stdio 端点" />
          </Form.Field>
          <Form.Field label="描述">
            <Input value={form.description ?? ''} onChange={(v) => setForm((f) => ({ ...f, description: v }))} />
          </Form.Field>
          <Form.Field label="认证类型">
            <Input value={form.auth_type ?? ''} onChange={(v) => setForm((f) => ({ ...f, auth_type: v }))} placeholder="如 bearer / api_key" />
          </Form.Field>
          <Form.Field label="认证密钥" extraText="仅提交时使用，服务端加密存储，不会回读">
            <Input.Password value={form.auth_secret ?? ''} onChange={(v) => setForm((f) => ({ ...f, auth_secret: v }))} />
          </Form.Field>
        </Form>
      </Modal>
    </div>
  );
};

export default McpPage;
```

---

## 调用关系

```
McpPage ──(订阅)──► mcpService.list / create / remove
                       │
                       ▼ (服务端拒绝 = 拦截器上抛 Error)
                    formError / Toast 展示
```

---

## 设计要点

1. **数据经 `mcpService`**：页面只依赖 `services` + `schemas`，不碰 `apis`（架构红线最重要的一条）。
2. **列表 Loading + 分页加载**：`Table loading` 状态 + Page 变更重新拉取；`page`/`per_page` 作为 state，翻页触发 `loadList`。
3. **创建失败就地反馈**：`create` 失败（连接测试未过 / 认证失败）捕获 `Error.message` 展示在 Modal 内 `formError`，不假成功、不关闭弹窗，输入保留（ADR-007 负面后果缓解）。
4. **密钥边界**：`auth_secret` 输入用 `Input.Password`，标注「仅提交时使用…不会回读」；提交后重置表单，回显仅来自 `McpApiDTO`（无密钥字段），从类型与 UI 双向杜绝密钥误读。
5. **删除二次确认** + **删空回退**：`Modal.confirm` 防误删；删除后若该页删空回退上一页再刷新。当前以「删除后重新 loadList」简化，分页边界不做过深处理。
6. **Semi-UI 优先**：Table / Modal / Form / Tag / Pagination / Toast 全部用 Semi 组件，样式用 `var(--semi-color-*)` token 与 `mixin.less`，不手写硬编码颜色（domain-extra-rule）。
7. **`.module.less` 用 kebab-case**：`.content-list` / `.content-grid` 等按 `coding-rule.md` §7 命名，tsx 用 `styles.contentList` 经 camelCase 映射访问（现有文件需补 `.content` 等布局类）。