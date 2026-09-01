// Agent 管理页：双视图（网格/列表） + 新增/编辑 + 详情 + 删除 + 启停 + mcp/skill 装配绑定/解绑。
// 数据经 agentService / mcpService / skillService（pages 不直接依赖 apis，见架构红线）。
// 决策依据：ADR-009 §3、ADR-007/008。绑定/解绑动作按 HEAD 版 openapi 路径调用，
// 绑定集查询经 GET /agent/{id}（AgentDetail.mcps/skills）。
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
  AgentListDTO,
  CreateAgentRequest,
  UpdateAgentRequest,
} from '@/schemas/agent-management';
import type { McpApiDTO } from '@/schemas/mcp';
import type { SkillApiDTO } from '@/schemas/skill';
import { agentService } from '@/services/agent';
import { modelService } from '@/services/model';
import { mcpService } from '@/services/mcp';
import { skillService } from '@/services/skill';
import type { ModelSelectOption } from '@/schemas/model';
import { FEmpty } from '@/components/f-empty';
import { FModalForm } from '@/components/f-modal-form';

const PER_PAGE = 10;
/** 绑定候选拉取量：绑定选择弹窗一次性取首页大页，满足多数场景（对齐「取首页分页」约定） */
const BIND_CANDIDATE_PAGE_SIZE = 100;

/** 无 provider_name 的模型归入的分组标题（对齐输入框配置区「其他」分组） */
const MODEL_GROUP_FALLBACK = '其他';

/** 详情弹窗绑定项的最小展示契约：列表 brief（AgentMcpBrief/AgentSkillBrief）与详情完整 DTO（McpApiDTO/SkillApiDTO）均满足 */
interface BoundView {
  id: string;
  name: string;
  /** 仅 MCP 展示端点（skill 无此字段） */
  endpoint?: string;
  enabled: boolean;
}

/** 详情弹窗数据：Agent 元信息 + 绑定展示项（getById 返回的 AgentDetail 可整体赋值） */
interface DetailView {
  id: string;
  tenant_id: string;
  owner_user_id: string;
  name: string;
  description: string;
  system_prompt: string;
  model_id: string;
  max_turns: number;
  max_cost_usd: number;
  enabled: boolean;
  mcps: BoundView[];
  skills: BoundView[];
}

/** 表单值：新增/编辑共用；enabled 仅在编辑态提交（openapi CreateAgentRequest 无 enabled 字段） */
interface AgentFormValues {
  name: string;
  model_id: string;
  description: string;
  system_prompt: string;
  max_turns: number;
  max_cost_usd: number;
  enabled: boolean;
}

/** 绑定选择弹窗状态：kind 区分 mcp/skill 候选源 */
interface BindModalState {
  visible: boolean;
  kind: 'mcp' | 'skill';
  loading: boolean;
  selectedIds: string[];
}

const emptyForm = (): AgentFormValues => ({
  name: '',
  model_id: '',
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
  const [detail, setDetail] = useState<DetailView | null>(null); // 详情弹窗（含绑定展示项）
  const [mcpCandidates, setMcpCandidates] = useState<McpApiDTO[]>([]); // 绑定候选：可绑定 MCP
  const [skillCandidates, setSkillCandidates] = useState<SkillApiDTO[]>([]); // 绑定候选：可绑定 Skill
  const [bindModal, setBindModal] = useState<BindModalState>({
    visible: false,
    kind: 'mcp',
    loading: false,
    selectedIds: [],
  });
  // 模型选项（对齐会话模型选择，ADR-033 决策 5）：挂载时拉一次 /models 精简列表供表单 Select / 展示映射
  const [modelOptions, setModelOptions] = useState<ModelSelectOption[]>([]);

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

  // 挂载时拉一次 /models（不随翻页重拉），供表单模型下拉与列表/详情模型名展示
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void modelService.listOptions().then(setModelOptions);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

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
          model_id: values.model_id,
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
          model_id: values.model_id,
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

  /** 重新拉取当前详情（绑定/解绑后刷新绑定集） */
  const refreshDetail = useCallback(async () => {
    if (!detail) return;
    try {
      const fresh = await agentService.getById(detail.id);
      setDetail(fresh);
    } catch (err) {
      Toast.error(err instanceof Error ? err.message : '刷新详情失败');
    }
  }, [detail]);

  const handleViewDetail = useCallback(async (record: AgentListDTO) => {
    // 先用列表数据即时展示（含绑定 brief，缺失时降级空数组），详情异步刷新覆盖为完整绑定集
    setDetail({ ...record, mcps: record.mcps ?? [], skills: record.skills ?? [] });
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

  /** 打开绑定选择弹窗并加载候选（排除已绑定项） */
  const openBindModal = useCallback(
    (kind: 'mcp' | 'skill') => {
      setBindModal({ visible: true, kind, loading: true, selectedIds: [] });
      const loadCandidates = async () => {
        try {
          if (kind === 'mcp') {
            const res = await mcpService.list({ page: 1, per_page: BIND_CANDIDATE_PAGE_SIZE });
            setMcpCandidates(res.items);
          } else {
            const res = await skillService.list({ page: 1, per_page: BIND_CANDIDATE_PAGE_SIZE });
            setSkillCandidates(res.items);
          }
        } catch (err) {
          Toast.error(err instanceof Error ? err.message : '加载绑定候选失败');
        } finally {
          setBindModal((m) => (m.kind === kind ? { ...m, loading: false } : m));
        }
      };
      void loadCandidates();
    },
    [],
  );

  /** 绑定确认：对选中项逐个调用绑定动作，成功后刷新详情 */
  const confirmBind = useCallback(async () => {
    if (!detail || bindModal.selectedIds.length === 0) return;
    setBindModal((m) => ({ ...m, loading: true }));
    try {
      const { id } = detail;
      for (const sid of bindModal.selectedIds) {
        if (bindModal.kind === 'mcp') {
          await agentService.bindMcp(id, sid);
        } else {
          await agentService.bindSkill(id, sid);
        }
      }
      Toast.success('绑定成功');
      setBindModal({ visible: false, kind: 'mcp', loading: false, selectedIds: [] });
      await refreshDetail();
    } catch (err) {
      Toast.error(err instanceof Error ? err.message : '绑定失败');
      setBindModal((m) => ({ ...m, loading: false }));
    }
  }, [bindModal, detail, refreshDetail]);

  /** 解绑：二次确认后调用解绑动作，成功后刷新详情 */
  const handleUnbind = useCallback(
    (kind: 'mcp' | 'skill', bound: BoundView) => {
      if (!detail) return;
      const typeText = kind === 'mcp' ? 'MCP' : 'Skill';
      Modal.confirm({
        title: '解绑确认',
        content: `确定要从 Agent「${detail.name}」解绑 ${typeText}「${bound.name}」吗？`,
        onOk: async () => {
          try {
            if (kind === 'mcp') {
              await agentService.unbindMcp(detail.id, bound.id);
            } else {
              await agentService.unbindSkill(detail.id, bound.id);
            }
            Toast.success('已解绑');
            await refreshDetail();
          } catch (err) {
            Toast.error(err instanceof Error ? err.message : '解绑失败');
          }
        },
      });
    },
    [detail, refreshDetail],
  );

  /** 绑定选择弹窗候选：排除已绑定项，按 kind 取对应源 */
  const bindCandidates = (bindModal.kind === 'mcp' ? mcpCandidates : skillCandidates).filter((c) =>
    bindModal.kind === 'mcp'
      ? !detail?.mcps.some((b) => b.id === c.id)
      : !detail?.skills.some((b) => b.id === c.id),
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
          <div className={styles.gridCardModel}>{modelLabelOf(item.model_id, modelOptions)}</div>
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
      { title: '模型', dataIndex: 'model_id', render: (_t: string, record: AgentApiDTO) => modelLabelOf(record.model_id, modelOptions) },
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

  /** 绑定区块：已绑定列表 + 绑定/解绑入口（kind 区分 mcp/skill） */
  const bindSection = (kind: 'mcp' | 'skill') => {
    const typeText = kind === 'mcp' ? 'MCP' : 'Skill';
    const list: BoundView[] = kind === 'mcp' ? detail?.mcps ?? [] : detail?.skills ?? [];
    return (
      <div className={styles.bindSection}>
        <div className={styles.bindSectionHeader}>
          <Typography.Text strong>已绑定 {typeText}</Typography.Text>
          <Button
            size="small"
            icon={<IconPlus size="small" />}
            onClick={() => openBindModal(kind)}
          >
            绑定
          </Button>
        </div>
        {list.length === 0 ? (
          <Typography.Text type="tertiary" className={styles.bindEmpty}>
            暂无绑定
          </Typography.Text>
        ) : (
          list.map((b) => (
            <div key={b.id} className={styles.bindRow}>
              <span className={styles.bindRowName}>{b.name}</span>
              {kind === 'mcp' && b.endpoint && (
                <span className={styles.bindRowMeta}>{b.endpoint}</span>
              )}
              <Tag color={b.enabled ? 'green' : 'grey'}>{b.enabled ? '启用' : '停用'}</Tag>
              <Button
                size="small"
                type="danger"
                theme="borderless"
                onClick={() => handleUnbind(kind, b)}
              >
                解绑
              </Button>
            </div>
          ))
        )}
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
      <FModalForm<AgentFormValues>
        key={formKey}
        modalProps={{
          title: editor.record ? `编辑 Agent - ${editor.record.name}` : '新增 Agent',
          visible: editor.visible,
          onCancel: () => setEditor({ visible: false, record: null }),
          confirmLoading: submitting,
          maskClosable: false,
          width: 520,
        }}
        formProps={{
          onSubmit: (v) => void handleSubmit(v),
          initValues: editor.record ? formFromRecord(editor.record) : emptyForm(),
          children: (
            <>
              <Form.Input
                field="name"
                label="名称"
                rules={[{ required: true, message: '请输入名称' }]}
                showClear
              />
              {/* 模型选择：对接 /models 精简列表，按 provider 分组（对齐会话模型选择）；value=model_id，未命中回退显示 ID */}
              <Form.Select
                field="model_id"
                label="模型"
                rules={[{ required: true, message: '请选择模型' }]}
                placeholder="选择模型"
                style={{ width: '100%' }}
              >
                {groupedModelOptions(modelOptions).map(([groupName, groupOptions]) => (
                  <Select.OptGroup key={groupName} label={groupName}>
                    {groupOptions.map((o) => (
                      <Select.Option key={o.value} value={o.value}>
                        {o.label}
                      </Select.Option>
                    ))}
                  </Select.OptGroup>
                ))}
              </Form.Select>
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
            </>
          ),
        }}
      />

      {/* 详情 Modal：Descriptions 全字段 + mcp/skill 装配绑定/解绑（绑定集经 getById 刷新） */}
      <Modal
        title={detail ? `Agent 详情 - ${detail.name}` : 'Agent 详情'}
        visible={!!detail}
        onCancel={() => setDetail(null)}
        footer={null}
        maskClosable
        width={680}
      >
        {detail && (
          <>
            <Descriptions
              row
              size="small"
              data={[
                { key: '名称', value: detail.name },
                { key: '模型', value: modelLabelOf(detail.model_id, modelOptions) },
                { key: '状态', value: detail.enabled ? '启用' : '停用' },
                { key: '轮次上限', value: detail.max_turns },
                { key: '成本上限(USD)', value: detail.max_cost_usd },
                { key: '租户 ID', value: detail.tenant_id },
                { key: 'Owner 用户 ID', value: detail.owner_user_id },
                { key: 'System Prompt', value: detail.system_prompt },
                { key: '描述', value: detail.description || '-' },
              ]}
            />
            <Divider margin="12px">绑定配置</Divider>
            {bindSection('mcp')}
            <Divider margin="12px" />
            {bindSection('skill')}
          </>
        )}
      </Modal>

      {/* 绑定选择 Modal：候选 Table 多选，确认后逐个绑定 */}
      <Modal
        title={`绑定 ${bindModal.kind === 'mcp' ? 'MCP server' : 'Skill'} - ${detail?.name ?? ''}`}
        visible={bindModal.visible}
        onCancel={() => setBindModal((m) => ({ ...m, visible: false }))}
        footer={null}
        maskClosable={false}
        width={560}
      >
        <Table
          rowKey="id"
          size="small"
          loading={bindModal.loading}
          dataSource={bindCandidates}
          rowSelection={{
            selectedRowKeys: bindModal.selectedIds,
            // Semi 的 keys 类型为 (string|number)[] 且可能为空；统一转 string 存入选中态
            onChange: (keys) =>
              setBindModal((m) => ({ ...m, selectedIds: (keys ?? []).map(String) })),
          }}
          columns={
            bindModal.kind === 'mcp'
              ? [
                  { title: '名称', dataIndex: 'name' },
                  { title: '端点', dataIndex: 'endpoint' },
                  {
                    title: '状态',
                    dataIndex: 'enabled',
                    width: 80,
                    render: (v: boolean) => (v ? '启用' : '停用'),
                  },
                ]
              : [
                  { title: '名称', dataIndex: 'name' },
                  { title: '描述', dataIndex: 'description' },
                  {
                    title: '状态',
                    dataIndex: 'enabled',
                    width: 80,
                    render: (v: boolean) => (v ? '启用' : '停用'),
                  },
                ]
          }
          pagination={false}
        />
        <div style={{ textAlign: 'right', marginTop: 16 }}>
          <Button
            theme="borderless"
            onClick={() => setBindModal((m) => ({ ...m, visible: false }))}
          >
            取消
          </Button>
          <Button
            theme="solid"
            loading={bindModal.loading}
            disabled={bindModal.selectedIds.length === 0}
            onClick={() => void confirmBind()}
            style={{ marginLeft: 8 }}
          >
            确定绑定
          </Button>
        </div>
      </Modal>
    </div>
  );
};

/** record → 表单初值（编辑回填） */
function formFromRecord(record: AgentApiDTO): AgentFormValues {
  return {
    name: record.name,
    model_id: record.model_id,
    description: record.description,
    system_prompt: record.system_prompt,
    max_turns: record.max_turns,
    max_cost_usd: record.max_cost_usd,
    enabled: record.enabled,
  };
}

/** model_id → 可读模型名：从 /models 选项按 value 命中返回 label；未命中（已下架/未加载）回退展示 ID */
function modelLabelOf(modelId: string, options: ModelSelectOption[]): string {
  return options.find((o) => o.value === modelId)?.label ?? modelId;
}

/** 按 provider（group）分组模型选项，供 Form.Select 的 OptGroup/Option 渲染（对齐输入框配置区分组逻辑） */
function groupedModelOptions(options: ModelSelectOption[]): Array<[string, ModelSelectOption[]]> {
  const map = new Map<string, ModelSelectOption[]>();
  for (const o of options) {
    const g = o.group || MODEL_GROUP_FALLBACK;
    const list = map.get(g) ?? [];
    list.push(o);
    map.set(g, list);
  }
  return [...map.entries()];
}

export default AgentPage;
