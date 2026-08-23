// 租户管理页：分页列表 + 新增/编辑共用 Modal+Form + 删除二次确认 + 空态。
// 数据经 tenantService（pages 不直接依赖 apis，见架构红线）。权限：仅 super_admin（路由/菜单层拦截）。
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
import type {
  TenantApiDTO,
  CreateTenantRequest,
  UpdateTenantRequest,
} from '@/schemas/tenant';
import { tenantService } from '@/services/tenant';
import FStatusTag from '@/components/f-status-tag';
import { FEmpty } from '@/components/f-empty';

const PER_PAGE = 10;

/** 表单值：新增/编辑共用 */
interface TenantFormValues {
  name: string;
  status: string;
}

/** 新增初值：默认状态 active（对齐后端常见默认） */
const emptyForm = (): TenantFormValues => ({ name: '', status: 'active' });

/** int64 epoch(秒) → 可读日期（展示格式化归页面，服务层保持裸数字） */
function formatTs(ts: number): string {
  return new Date(ts * 1000).toLocaleString();
}

const TenantPage: React.FC = () => {
  const [items, setItems] = useState<TenantApiDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [formKey, setFormKey] = useState(0); // 每次打开弹窗自增，强制重挂 Form 以清空上次输入
  const [editor, setEditor] = useState<{ visible: boolean; record: TenantApiDTO | null }>({
    visible: false,
    record: null,
  });
  const [submitting, setSubmitting] = useState(false);

  const loadList = useCallback(
    async (targetPage?: number) => {
      const p = targetPage ?? page;
      setLoading(true);
      try {
        const res = await tenantService.list({ page: p, per_page: PER_PAGE });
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

  const openEdit = (record: TenantApiDTO) => {
    setEditor({ visible: true, record });
    setFormKey((k) => k + 1);
  };

  // 提交：record ? update(id, values) : create(values)；失败 Toast 且弹窗不关（输入保留）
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
    (record: TenantApiDTO) => {
      Modal.confirm({
        title: '删除确认',
        content: `确定要删除租户「${record.name}」吗？删除后其下归属将受影响，且不可恢复。`,
        onOk: async () => {
          try {
            await tenantService.remove(record.id);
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
    { title: '名称', dataIndex: 'name' },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (_text: string, record: TenantApiDTO) => <FStatusTag value={record.status} />,
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      width: 180,
      render: (_text: number, record: TenantApiDTO) => formatTs(record.created_at),
    },
    {
      title: '操作',
      dataIndex: 'op',
      width: 140,
      render: (_text: string, record: TenantApiDTO) => (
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
        <Typography.Title heading={5}>租户管理</Typography.Title>
        <Space>
          <Button size="small" icon={<IconPlus size="small" />} onClick={openCreate}>
            新增
          </Button>
        </Space>
      </div>

      <div className={styles.content}>
        {items.length === 0 && !loading ? (
          <div className={styles.listContainer}>
            <FEmpty title="暂无租户。点击「新增」创建第一个租户" />
          </div>
        ) : (
          <div className={styles.listContainer}>
            <Table<TenantApiDTO>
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

      {/* 新增/编辑共用 Modal+Form：name 必填，status 下拉必选 */}
      <Modal
        key={formKey}
        title={editor.record ? `编辑租户 - ${editor.record.name}` : '新增租户'}
        visible={editor.visible}
        onCancel={() => setEditor({ visible: false, record: null })}
        footer={null}
        maskClosable={false}
        width={440}
      >
        <Form<TenantFormValues>
          onSubmit={(v) => void handleSubmit(v)}
          labelPosition="left"
          initValues={editor.record ? formFromRecord(editor.record) : emptyForm()}
        >
          <Form.Input
            field="name"
            label="名称"
            rules={[{ required: true, message: '请输入租户名' }]}
            showClear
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

/** record → 表单初值（编辑回填） */
function formFromRecord(record: TenantApiDTO): TenantFormValues {
  return { name: record.name, status: record.status };
}

export default TenantPage;
