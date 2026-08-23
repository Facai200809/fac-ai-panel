// Agent 管理页：双视图（网格/列表） + 新增/编辑 + 详情 + 删除 + 启停。
// 数据经 agentService（pages 不直接依赖 apis，见架构红线）。决策依据：ADR-009 §3。
import React, { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Descriptions,
  Divider,
  Form,
  Modal,
  Pagination,
  Select,
  Space,
  Table,
  Tag,
  Toast,
  Typography,
} from '@douyinfe/semi-ui';
import { IconGridView, IconListView, IconPlus } from '@douyinfe/semi-icons';
import styles from './index.module.less';
import type {
  AgentApiDTO,
  CreateAgentRequest,
  UpdateAgentRequest,
} from '@/schemas/agent-management';
import { agentService } from '@/services/agent';
import { FEmpty } from '@/components/f-empty';

const PER_PAGE = 10;

/** 表单值：新增/编辑共用；enabled 仅在编辑态提交（openapi CreateAgentRequest 无 enabled 字段） */
interface AgentFormValues {
  name: string;
  model: string;
  description: string;
  system_prompt: string;
  max_turns: number;
  max_cost_usd: number;
  enabled: boolean;
}

const emptyForm = (): AgentFormValues => ({
  name: '',
  model: '',
  description: '',
  system_prompt: '',
  max_turns: 0,
  max_cost_usd: 0,
  enabled: true,
});

const AgentPage: React.FC = () => {
  const [mode, setMode] = useState('grid'); // 视图切换外壳
  const [items, setItems] = useState<AgentApiDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [formKey, setFormKey] = useState(0); // 每次打开弹窗自增，强制重挂 Form 以清空上次输入
  const [editor, setEditor] = useState<{ visible: boolean; record: AgentApiDTO | null }>({
    visible: false,
    record: null,
  });
  const [submitting, setSubmitting] = useState(false);
  const [detail, setDetail] = useState<AgentApiDTO | null>(null); // 详情弹窗

  const loadList = useCallback(
    async (targetPage?: number) => {
      const p = targetPage ?? page;
      setLoading(true);
      try {
        const res = await agentService.list({ page: p, per_page: PER_PAGE });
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
    // 初始加载延迟一帧再触发，避免在 effect 内同步 setState（react-hooks/set-state-in-effect）；
    // 语义无变化，仅把 loadList 的 setLoading 移到 effect 返回之后。
    const timer = window.setTimeout(() => {
      void loadList();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadList]);

  const openCreate = () => {
    setEditor({ visible: true, record: null });
    setFormKey((k) => k + 1);
  };

  const openEdit = (record: AgentApiDTO) => {
    setEditor({ visible: true, record });
    setFormKey((k) => k + 1);
  };

  // 提交：record ? update(id, values) : create(values)；失败 Toast 且弹窗不关（输入保留）
  const handleSubmit = async (values: AgentFormValues) => {
    setSubmitting(true);
    try {
      if (editor.record) {
        const payload: UpdateAgentRequest = {
          name: values.name,
          model: values.model,
          description: values.description,
          system_prompt: values.system_prompt,
          max_turns: values.max_turns,
          max_cost_usd: values.max_cost_usd,
          enabled: values.enabled, // 编辑态提交启停（唯一入口）
        };
        await agentService.update(editor.record.id, payload);
        Toast.success('Agent 更新成功');
      } else {
        const payload: CreateAgentRequest = {
          name: values.name,
          model: values.model,
          description: values.description,
          system_prompt: values.system_prompt,
          max_turns: values.max_turns,
          max_cost_usd: values.max_cost_usd,
        };
        await agentService.create(payload);
        Toast.success('Agent 创建成功');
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

  const handleViewDetail = useCallback(async (record: AgentApiDTO) => {
    setDetail({ ...record }); // 先用列表数据即时展示，详情异步刷新覆盖
    try {
      const fresh = await agentService.getById(record.id);
      setDetail(fresh);
    } catch (err) {
      Toast.error(err instanceof Error ? err.message : '加载详情失败');
    }
  }, []);

  const handleDelete = useCallback(
    (record: AgentApiDTO) => {
      Modal.confirm({
        title: '删除确认',
        content: `确定要删除 Agent「${record.name}」吗？`,
        onOk: async () => {
          try {
            await agentService.remove(record.id);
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

  const gridContent = () => (
    <div className={styles.gridContainer}>
      {items.map((item) => (
        <div key={item.id} className={styles.gridCard}>
          <div className={styles.gridCardTop}>
            <Typography.Title heading={6} ellipsis className={styles.gridCardTitle}>
              {item.name}
            </Typography.Title>
            <Tag color={item.enabled ? 'green' : 'grey'}>{item.enabled ? '启用' : '停用'}</Tag>
          </div>
          <div className={styles.gridCardModel}>{item.model}</div>
          <div className={styles.gridCardMeta}>
            <span className={styles.gridCardMetaItem}>轮次 {item.max_turns}</span>
            <span className={styles.gridCardMetaItem}>上限 ${item.max_cost_usd}</span>
          </div>
          {item.description ? (
            <div className={styles.gridCardDesc}>{item.description}</div>
          ) : (
            <div className={styles.gridCardEmptyDesc}>暂无描述</div>
          )}
          <div className={styles.gridCardFooter}>
            <Space>
              <Button size="small" theme="borderless" onClick={() => handleViewDetail(item)}>
                查看详情
              </Button>
              <Button size="small" theme="borderless" onClick={() => openEdit(item)}>
                编辑
              </Button>
              <Button
                size="small"
                type="danger"
                theme="borderless"
                onClick={() => handleDelete(item)}
              >
                删除
              </Button>
            </Space>
          </div>
        </div>
      ))}
    </div>
  );

  const listContent = () => {
    const cols = [
      { title: '名称', dataIndex: 'name' },
      { title: '模型', dataIndex: 'model' },
      {
        title: '启用',
        dataIndex: 'enabled',
        width: 80,
        render: (_text: string, record: AgentApiDTO) => (
          <Tag color={record.enabled ? 'green' : 'grey'}>{record.enabled ? '启用' : '停用'}</Tag>
        ),
      },
      { title: '轮次上限', dataIndex: 'max_turns', width: 100 },
      { title: '成本上限', dataIndex: 'max_cost_usd', width: 110 },
      {
        title: '操作',
        dataIndex: 'op',
        width: 220,
        render: (_text: string, record: AgentApiDTO) => (
          <Space>
            <Button size="small" theme="borderless" onClick={() => handleViewDetail(record)}>
              查看详情
            </Button>
            <Button size="small" theme="borderless" onClick={() => openEdit(record)}>
              编辑
            </Button>
            <Button
              size="small"
              type="danger"
              theme="borderless"
              onClick={() => handleDelete(record)}
            >
              删除
            </Button>
          </Space>
        ),
      },
    ];

    return (
      <div className={styles.listContainer}>
        <Table<AgentApiDTO>
          columns={cols}
          dataSource={items}
          rowKey="id"
          loading={loading}
          pagination={false}
        />
      </div>
    );
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <Typography.Title heading={5}>Agent-智能体</Typography.Title>
        <Space>
          <Button size="small" icon={<IconPlus size="small" />} onClick={openCreate}>
            新增
          </Button>
          <Divider layout="vertical" />
          <Select size="small" prefix="租户筛选" style={{ width: 300 }} placeholder="本期暂不联动" />
          <Divider layout="vertical" />
          <Button
            size="small"
            icon={<IconListView size="small" />}
            onClick={() => setMode('list')}
            theme={mode === 'list' ? 'solid' : 'borderless'}
          />
          <Button
            size="small"
            icon={<IconGridView size="small" />}
            onClick={() => setMode('grid')}
            theme={mode === 'grid' ? 'solid' : 'borderless'}
          />
        </Space>
      </div>

      <div className={styles.content}>
        {items.length === 0 && !loading ? (
          <div className={styles.listContainer}>
            <FEmpty title="暂无 Agent。点击「新增」创建第一个智能体" />
          </div>
        ) : mode === 'grid' ? (
          gridContent()
        ) : (
          listContent()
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

      {/* 新增/编辑共用 Modal+Form：name/model/description/system_prompt 必填；编辑态追加 enabled Switch */}
      <Modal
        key={formKey}
        title={editor.record ? `编辑 Agent - ${editor.record.name}` : '新增 Agent'}
        visible={editor.visible}
        onCancel={() => setEditor({ visible: false, record: null })}
        footer={null}
        maskClosable={false}
        width={520}
      >
        <Form<AgentFormValues>
          onSubmit={(v) => void handleSubmit(v)}
          labelPosition="left"
          initValues={editor.record ? formFromRecord(editor.record) : emptyForm()}
        >
          <Form.Input
            field="name"
            label="名称"
            rules={[{ required: true, message: '请输入名称' }]}
            showClear
          />
          <Form.Input
            field="model"
            label="模型 (provider/model)"
            rules={[{ required: true, message: '请输入模型' }]}
            showClear
            placeholder="如 openai/gpt-4o"
          />
          <Form.Input
            field="description"
            label="描述"
            rules={[{ required: true, message: '请输入描述' }]}
            showClear
          />
          <Form.TextArea
            field="system_prompt"
            label="System Prompt"
            rules={[{ required: true, message: '请输入 System Prompt' }]}
            placeholder="指导主体段，会注入完整 system_prompt 最末段"
            autosize={{ minRows: 3, maxRows: 6 }}
          />
          <Form.InputNumber field="max_turns" label="轮次上限 (0=无限制)" min={0} />
          <Form.InputNumber field="max_cost_usd" label="成本上限 (USD, 0=无限制)" min={0} />
          {editor.record && (
            <Form.Switch field="enabled" label="启用" extraText="Agent 启停的唯一入口，提交后经更新接口生效" />
          )}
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

      {/* 详情 Modal：Descriptions 全字段（含 tenant/owner/预算/启停，无时间戳——AgentMeta 不含时间戳） */}
      <Modal
        title={detail ? `Agent 详情 - ${detail.name}` : 'Agent 详情'}
        visible={!!detail}
        onCancel={() => setDetail(null)}
        footer={null}
        maskClosable
        width={560}
      >
        {detail && (
          <Descriptions
            row
            size="small"
            data={[
              { key: '名称', value: detail.name },
              { key: '模型', value: detail.model },
              { key: '状态', value: detail.enabled ? '启用' : '停用' },
              { key: '轮次上限', value: detail.max_turns },
              { key: '成本上限(USD)', value: detail.max_cost_usd },
              { key: '租户 ID', value: detail.tenant_id },
              { key: 'Owner 用户 ID', value: detail.owner_user_id },
              { key: 'System Prompt', value: detail.system_prompt },
              { key: '描述', value: detail.description || '-' },
            ]}
          />
        )}
      </Modal>
    </div>
  );
};

/** record → 表单初值（编辑回填） */
function formFromRecord(record: AgentApiDTO): AgentFormValues {
  return {
    name: record.name,
    model: record.model,
    description: record.description,
    system_prompt: record.system_prompt,
    max_turns: record.max_turns,
    max_cost_usd: record.max_cost_usd,
    enabled: record.enabled,
  };
}

export default AgentPage;