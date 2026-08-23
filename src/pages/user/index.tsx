// 用户管理页：分页列表 + 新增/编辑共用 Modal+Form + 删除二次确认 + 空态。
// 数据经 userService（pages 不直接依赖 apis，见架构红线）。权限：super_admin + tenant_admin（路由/菜单层拦截）。
// 决策依据：ADR-010 §4、docs/plans/09 步骤 05。
import React, { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Form,
  Modal,
  Pagination,
  Space,
  Table,
  Toast,
  Typography,
} from '@douyinfe/semi-ui';
import { IconPlus } from '@douyinfe/semi-icons';
import styles from './index.module.less';
import {
  ROLE_LABELS,
} from '@/schemas/user';
import type {
  UserApiDTO,
  UserRole,
  CreateUserRequest,
  UpdateUserRequest,
} from '@/schemas/user';
import { userService } from '@/services/user';
import FStatusTag from '@/components/f-status-tag';
import { FEmpty } from '@/components/f-empty';

const PER_PAGE = 10;

/** 角色取值 → Tag 文案/颜色（依赖 ROLE_LABELS 中文；未知回退原文） */
function roleMapper(role: string): { text: string; color: 'red' | 'blue' | 'green' | 'grey' } {
  switch (role as UserRole) {
    case 'super_admin':
      return { text: ROLE_LABELS.super_admin, color: 'red' };
    case 'tenant_admin':
      return { text: ROLE_LABELS.tenant_admin, color: 'blue' };
    case 'user':
      return { text: ROLE_LABELS.user, color: 'green' };
    default:
      return { text: role, color: 'grey' };
  }
}

/** 表单值：新增/编辑共用；password 仅编辑态可留空（留空即不改密） */
interface UserFormValues {
  username: string;
  password: string;
  role: UserRole;
  status: string;
  display_name: string;
  email: string;
  phone: string;
}

const emptyForm = (): UserFormValues => ({
  username: '',
  password: '',
  role: 'user',
  status: 'active',
  display_name: '',
  email: '',
  phone: '',
});

/** int64 epoch(秒) → 可读日期（展示格式化归页面，服务层保持裸数字） */
function formatTs(ts: number): string {
  return new Date(ts * 1000).toLocaleString();
}

const UserPage: React.FC = () => {
  const [items, setItems] = useState<UserApiDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [formKey, setFormKey] = useState(0); // 每次打开弹窗自增，强制重挂 Form 以清空上次输入
  const [editor, setEditor] = useState<{ visible: boolean; record: UserApiDTO | null }>({
    visible: false,
    record: null,
  });
  const [submitting, setSubmitting] = useState(false);

  const loadList = useCallback(
    async (targetPage?: number) => {
      const p = targetPage ?? page;
      setLoading(true);
      try {
        const res = await userService.list({ page: p, per_page: PER_PAGE });
        setItems(res.items);
        setTotal(res.total);
      } catch (err) {
        Toast.error(err instanceof Error ? err.message : '加载列表失败');
      } finally {
        setLoading(false);
      }
    },
    [page],
  );

  useEffect(() => {
    // 初始加载延迟一帧再触发，避免在 effect 内同步 setState（react-hooks/set-state-in-effect）
    const timer = window.setTimeout(() => {
      void loadList();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadList]);

  const openCreate = () => {
    setEditor({ visible: true, record: null });
    setFormKey((k) => k + 1);
  };

  const openEdit = (record: UserApiDTO) => {
    setEditor({ visible: true, record });
    setFormKey((k) => k + 1);
  };

  // 提交：record ? update : create；编辑态 password 留空则不并入 payload（不改密）；失败 Toast 且弹窗不关
  const handleSubmit = async (values: UserFormValues) => {
    setSubmitting(true);
    try {
      if (editor.record) {
        const payload: UpdateUserRequest = {
          display_name: values.display_name || null,
          email: values.email || null,
          phone: values.phone || null,
          role: values.role,
          status: values.status,
          ...(values.password ? { password: values.password } : {}),
        };
        await userService.update(editor.record.id, payload);
        Toast.success('用户更新成功');
      } else {
        const payload: CreateUserRequest = {
          username: values.username,
          password: values.password,
          role: values.role,
          status: values.status,
          display_name: values.display_name || null,
          email: values.email || null,
          phone: values.phone || null,
        };
        await userService.create(payload);
        Toast.success('用户创建成功');
      }
      setEditor({ visible: false, record: null });
      setPage(1);
      await loadList(1);
    } catch (err) {
      Toast.error(err instanceof Error ? err.message : '提交失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = useCallback(
    (record: UserApiDTO) => {
      Modal.confirm({
        title: '删除确认',
        content: `确定要删除用户「${record.username}」吗？`,
        onOk: async () => {
          try {
            await userService.remove(record.id);
            Toast.success('已删除');
            await loadList();
          } catch (err) {
            Toast.error(err instanceof Error ? err.message : '删除失败');
          }
        },
      });
    },
    [loadList],
  );

  const cols = [
    { title: '用户名', dataIndex: 'username', width: 160 },
    { title: '显示名', dataIndex: 'display_name', render: (_t: string, r: UserApiDTO) => r.display_name || '-' },
    {
      title: '角色',
      dataIndex: 'role',
      width: 120,
      render: (_text: string, record: UserApiDTO) => <FStatusTag value={record.role} map={roleMapper} />,
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (_text: string, record: UserApiDTO) => <FStatusTag value={record.status} />,
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      width: 180,
      render: (_text: number, record: UserApiDTO) => formatTs(record.created_at),
    },
    {
      title: '操作',
      dataIndex: 'op',
      width: 140,
      render: (_text: string, record: UserApiDTO) => (
        <Space>
          <Button size="small" theme="borderless" onClick={() => openEdit(record)}>
            编辑
          </Button>
          <Button size="small" type="danger" theme="borderless" onClick={() => handleDelete(record)}>
            删除
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <Typography.Title heading={5}>用户管理</Typography.Title>
        <Space>
          <Button size="small" icon={<IconPlus size="small" />} onClick={openCreate}>
            新增
          </Button>
        </Space>
      </div>

      <div className={styles.content}>
        {items.length === 0 && !loading ? (
          <div className={styles.listContainer}>
            <FEmpty title="暂无用户。点击「新增」创建第一个用户" />
          </div>
        ) : (
          <div className={styles.listContainer}>
            <Table<UserApiDTO>
              columns={cols}
              dataSource={items}
              rowKey="id"
              loading={loading}
              pagination={false}
            />
          </div>
        )}
        {total > PER_PAGE && (
          <Pagination
            total={total}
            pageSize={PER_PAGE}
            currentPage={page}
            onPageChange={(p) => setPage(p)}
          />
        )}
      </div>

      {/* 新增/编辑共用 Modal+Form：username/password/role/status 新增必填；编辑时 password 留空即不改密 */}
      <Modal
        key={formKey}
        title={editor.record ? `编辑用户 - ${editor.record.username}` : '新增用户'}
        visible={editor.visible}
        onCancel={() => setEditor({ visible: false, record: null })}
        footer={null}
        maskClosable={false}
        width={520}
      >
        <Form<UserFormValues>
          onSubmit={(v) => void handleSubmit(v)}
          labelPosition="left"
          initValues={editor.record ? formFromRecord(editor.record) : emptyForm()}
        >
          <Form.Input
            field="username"
            label="用户名"
            rules={[{ required: true, message: '请输入用户名' }]}
            showClear
            disabled={!!editor.record}
          />
          <Form.Input
            field="password"
            label="密码"
            mode="password"
            rules={editor.record ? [] : [{ required: true, message: '请输入初始密码' }]}
            extraText={editor.record ? '留空则不修改密码' : undefined}
            showClear
          />
          <Form.Select
            field="role"
            label="角色"
            style={{ width: '100%' }}
            optionList={[
              { value: 'super_admin', label: ROLE_LABELS.super_admin },
              { value: 'tenant_admin', label: ROLE_LABELS.tenant_admin },
              { value: 'user', label: ROLE_LABELS.user },
            ]}
          />
          <Form.Select
            field="status"
            label="状态"
            style={{ width: '100%' }}
            optionList={[
              { value: 'active', label: '生效中' },
              { value: 'inactive', label: '已停用' },
              { value: 'suspended', label: '已冻结' },
            ]}
          />
          <Form.Input field="display_name" label="显示名" showClear />
          <Form.Input field="email" label="邮箱" showClear />
          <Form.Input field="phone" label="手机号" showClear />
          <div style={{ textAlign: 'right', marginTop: 16 }}>
            <Button theme="borderless" onClick={() => setEditor({ visible: false, record: null })}>
              取消
            </Button>
            <Button htmlType="submit" theme="solid" loading={submitting} style={{ marginLeft: 8 }}>
              确定
            </Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};

/** record → 表单初值（编辑回填；password 留空代表不改） */
function formFromRecord(record: UserApiDTO): UserFormValues {
  return {
    username: record.username,
    password: '',
    role: record.role,
    status: record.status,
    display_name: record.display_name ?? '',
    email: record.email ?? '',
    phone: record.phone ?? '',
  };
}

export default UserPage;
