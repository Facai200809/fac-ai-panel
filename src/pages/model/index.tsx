// 模型管理页：单页左右布局——左 40% Provider 窄列表（形似 sidebar）+ 右 60% Model 网格卡片。
// 选中左侧 Provider 联动展示其模型；覆盖 Provider CRUD（含 api-key 加密）、Model CRUD（含设全局默认兜底）。
// 数据经 providerService / modelService（pages 不直接依赖 apis，见架构红线）。决策依据：ADR-011 §2/§4。
// 仅超级管理员（x-auth: super_admin）：路由 RequireRole + 菜单 roles 隐藏，接口 403 兜底。
import React, { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Divider,
  Empty,
  Form,
  Modal,
  Space,
  Spin,
  Tag,
  Toast,
  Typography,
} from '@douyinfe/semi-ui';
import { IconPlus } from '@douyinfe/semi-icons';
import styles from './index.module.less';
import type { ProviderApiDTO, CreateProviderRequest, UpdateProviderRequest } from '@/schemas/provider';
import type { ModelApiDTO, CreateModelRequest, UpdateModelRequest } from '@/schemas/model';
import { providerService } from '@/services/provider';
import { modelService } from '@/services/model';
import { FModalForm } from '@/components/f-modal-form';
import FCard from '@/components/f-card';

/** 列表每页数量（一次性拉取做前端联动；模型/提供方数量有限） */
const PER_PAGE = 100;

/** 表单值类型（api_key 仅创建/重加密时提交，编辑回显留空） */
interface ProviderFormValues {
  name: string;
  base_url: string;
  provider: string;
  api_key: string;
}

interface ModelFormValues {
  model_name: string;
  /** 输入单价（元/M；0/空 = 未定价） */
  input_price?: number;
  /** 输出单价（元/M；0/空 = 未定价） */
  output_price?: number;
  /** embedding 向量维度（空 = chat 模型不标注；一期 embedding 支持 1024 / 2048） */
  embedding_dim?: number;
}

const ModelManagePage: React.FC = () => {
  // ── Provider 状态（左栏）──
  const [providers, setProviders] = useState<ProviderApiDTO[]>([]);
  const [provLoading, setProvLoading] = useState(false);
  // 当前选中 Provider（默认首个）；null=无提供方
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);

  // ── 右侧 Model 状态（当前选中 provider 下的模型）──
  const [models, setModels] = useState<ModelApiDTO[]>([]);
  const [modelLoading, setModelLoading] = useState(false);

  // ── 表单弹窗状态 ──
  const [provEditor, setProvEditor] = useState<{ visible: boolean; record: ProviderApiDTO | null }>({
    visible: false,
    record: null,
  });
  const [modelEditor, setModelEditor] = useState<{ visible: boolean; record: ModelApiDTO | null }>({
    visible: false,
    record: null,
  });
  const [submitting, setSubmitting] = useState(false);

  // ── Provider 加载：成功后默认选中首个（保证右侧非空联动）──
  const loadProviders = useCallback(async () => {
    setProvLoading(true);
    try {
      const res = await providerService.list({ page: 1, per_page: PER_PAGE });
      setProviders(res.items);
      setSelectedProviderId((prev) => {
        // 已有选中且仍存在则保持，否则回退首个
        if (prev && res.items.some((p) => p.id === prev)) return prev;
        return res.items[0]?.id ?? null;
      });
    } catch (err) {
      Toast.error(err instanceof Error ? err.message : '加载提供方列表失败');
    } finally {
      setProvLoading(false);
    }
  }, []);

  useEffect(() => {
    // 初始加载延迟一帧再触发，避免在 effect 内同步 setState（react-hooks/set-state-in-effect）
    const timer = window.setTimeout(() => {
      void loadProviders();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadProviders]);

  // 选中 Provider 变化 → 加载其下模型
  const loadModels = useCallback(async (providerId: string | null) => {
    if (!providerId) {
      setModels([]);
      return;
    }
    setModelLoading(true);
    try {
      const res = await modelService.list({ page: 1, per_page: PER_PAGE });
      setModels(res.items.filter((m) => m.provider_id === providerId));
    } catch (err) {
      Toast.error(err instanceof Error ? err.message : '加载模型列表失败');
    } finally {
      setModelLoading(false);
    }
  }, []);

  // selectedProviderId 变化时联动刷新右侧（含首次默认选中）
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadModels(selectedProviderId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [selectedProviderId, loadModels]);

  // ── Provider 操作 ──
  const openProviderEditor = (record: ProviderApiDTO | null) => {
    setProvEditor({ visible: true, record });
  };

  const handleProviderSubmit = async (values: ProviderFormValues) => {
    setSubmitting(true);
    try {
      if (provEditor.record) {
        const payload: UpdateProviderRequest = {
          name: values.name?.trim() || null,
          base_url: values.base_url?.trim() || null,
          provider: values.provider?.trim() || null,
          // api_key 留空表示不变更密钥；仅输入时才提交重加密
          api_key: values.api_key ? values.api_key : null,
        };
        await providerService.update(provEditor.record.id, payload);
        Toast.success('提供方更新成功');
      } else {
        const payload: CreateProviderRequest = {
          name: values.name.trim(),
          base_url: values.base_url.trim(),
          provider: values.provider.trim(),
          api_key: values.api_key,
        };
        await providerService.create(payload);
        Toast.success('提供方创建成功');
      }
      setProvEditor({ visible: false, record: null });
      await loadProviders();
    } catch (err) {
      // 失败展示后端错误，不假成功（弹窗不关，输入保留）
      Toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleProviderDelete = useCallback(
    (record: ProviderApiDTO) => {
      Modal.confirm({
        title: '删除提供方',
        content: `确定删除提供方「${record.name}」吗？若其下仍有关联模型，请先删除/迁移模型后再删除提供方。`,
        okType: 'danger',
        okText: '删除',
        cancelText: '取消',
        onOk: async () => {
          try {
            await providerService.remove(record.id);
            Toast.success('已删除');
            await loadProviders();
          } catch (err) {
            Toast.error(err instanceof Error ? err.message : '删除失败');
          }
        },
      });
    },
    [loadProviders],
  );

  // ── Model 操作 ──
  const openModelEditor = (record: ModelApiDTO | null) => {
    if (!record && !selectedProviderId) {
      Toast.warning('请先新增或选中一个提供方');
      return;
    }
    setModelEditor({ visible: true, record });
  };

  const handleModelSubmit = async (values: ModelFormValues) => {
    if (!values.model_name?.trim()) {
      Toast.warning('请输入模型名');
      return;
    }
    setSubmitting(true);
    try {
      if (modelEditor.record) {
        const payload: UpdateModelRequest = {
          model_name: values.model_name.trim(),
          // 编辑保留原 provider_id（一个模型只属一个提供方，不在编辑弹窗改归属，避免浏览误移）
          provider_id: null,
          // 单价（元/M）：表单留空按 0（未定价）提交，避免误保留旧价
          input_price: values.input_price ?? 0,
          output_price: values.output_price ?? 0,
          embedding_dim: values.embedding_dim ?? null,
        };
        await modelService.update(modelEditor.record.id, payload);
        Toast.success('模型更新成功');
      } else {
        const payload: CreateModelRequest = {
          model_name: values.model_name.trim(),
          provider_id: selectedProviderId!,
          // 单价（元/M，ADR-062）：不填 = 0 未定价
          input_price: values.input_price ?? 0,
          output_price: values.output_price ?? 0,
          embedding_dim: values.embedding_dim ?? null,
        };
        await modelService.create(payload);
        Toast.success('模型创建成功');
      }
      setModelEditor({ visible: false, record: null });
      await loadModels(selectedProviderId);
    } catch (err) {
      Toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleModelDelete = useCallback(
    (record: ModelApiDTO) => {
      Modal.confirm({
        title: '删除模型',
        content: `确定删除模型「${record.model_name}」吗？`,
        okType: 'danger',
        okText: '删除',
        cancelText: '取消',
        onOk: async () => {
          try {
            await modelService.remove(record.id);
            Toast.success('已删除');
            await loadModels(selectedProviderId);
          } catch (err) {
            Toast.error(err instanceof Error ? err.message : '删除失败');
          }
        },
      });
    },
    [selectedProviderId, loadModels],
  );

  const handleSetDefault = useCallback(
    async (record: ModelApiDTO) => {
      try {
        await modelService.setDefault(record.id);
        Toast.success('已设为全局默认模型');
        await loadModels(selectedProviderId);
      } catch (err) {
        Toast.error(err instanceof Error ? err.message : '设置默认失败');
      }
    },
    [selectedProviderId, loadModels],
  );

  const selectedProvider = providers.find((p) => p.id === selectedProviderId) ?? null;

  return (
    <div className={styles.container}>

      {/* 左栏：Provider 列表（约 40%） */}
      <FCard
        className={styles.providerPane}
        title="模型提供方"
        headerExtraContent={<Button size="small" icon={<IconPlus size="small" />} onClick={() => openProviderEditor(null)}>
          新增
        </Button>}
      >
        <div className={styles.providerList}>
          {provLoading ? (
            <div style={{ textAlign: 'center', padding: 16 }}>
              <Spin />
            </div>
          ) : providers.length === 0 ? (
            <Empty description="暂无提供方，点击上方新增" />
          ) : (
            providers.map((p) => (
              <div
                key={p.id}
                className={`${styles.providerItem} ${p.id === selectedProviderId ? styles.providerItemActive : ''}`}
                onClick={() => setSelectedProviderId(p.id)}
              >
                <div className={styles.providerItemMain}>
                  <div className={styles.providerItemName}>{p.name}</div>
                  <div className={styles.providerItemMeta}>{p.provider} · {p.base_url}</div>
                </div>
                <Space wrap={false}>
                  <Button
                    size="small"
                    theme="borderless"
                    onClick={(e) => {
                      e.stopPropagation();
                      openProviderEditor(p);
                    }}
                  >
                    编辑
                  </Button>
                  <Button
                    size="small"
                    type="danger"
                    theme="borderless"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleProviderDelete(p);
                    }}
                  >
                    删除
                  </Button>
                </Space>
              </div>
            ))
          )}
        </div>
      </FCard>

      {/* 右栏：Model 网格卡片（约 60%），展示当前选中 Provider 下的模型 */}
      <div className={styles.modelPane}>
        <div className={styles.modelPaneHeader}>
          <Typography.Text strong>
            {selectedProvider ? `${selectedProvider.name} - 模型列表` : '模型'}
          </Typography.Text>
          <Space>

            <Typography.Text type="tertiary" size="small">
              {models.length} 个
            </Typography.Text>
            <Divider layout='vertical' />
            <Button
              size="small"
              icon={<IconPlus size="small" />}
              onClick={() => openModelEditor(null)}
            >
              新增模型
            </Button>
          </Space>
        </div>
        <div className={styles.gridContainer}>
          {modelLoading ? (
            <div style={{ textAlign: 'center', padding: 16 }}>
              <Spin />
            </div>
          ) : !selectedProvider ? (
            <div style={{ gridColumn: '1 / -1' }}>
              <Empty description="请先新增或选中一个提供方" />
            </div>
          ) : models.length === 0 ? (
            <div style={{ gridColumn: '1 / -1' }}>
              <Empty description="该提供方下暂无模型，点击右上角新增模型" />
            </div>
          ) : (
            models.map((m) => (
              <FCard
                key={m.id}
                title={m.model_name}
                bodyStyle={{ padding: 8 }}
                headerExtraContent={m.is_default && <Tag color="blue">默认</Tag>}
              >
                <Typography.Text type='tertiary' style={{ display: 'block', fontSize: 12 }}>
                  {`输入 ¥${(m.input_price ?? 0).toString()}/M · 输出 ¥${(m.output_price ?? 0).toString()}/M${(m.input_price ?? 0) <= 0 && (m.output_price ?? 0) <= 0 ? '（未定价）' : ''}`}
                </Typography.Text>
                <Space style={{ width: '100%' }}>
                  {
                    !m.is_default && <Button block size="small" theme="solid" type='tertiary' onClick={() => void handleSetDefault(m)}>
                      设为默认
                    </Button>
                  }
                  <Button block size="small" theme="solid" onClick={() => openModelEditor(m)}>
                    编辑
                  </Button>
                  <Button block size="small" theme='solid' type="danger" onClick={() => handleModelDelete(m)}>
                    删除
                  </Button>
                </Space>
              </FCard>
            ))
          )}
        </div>
      </div>


      {/* Provider 新增/编辑 Modal */}
      <FModalForm<ProviderFormValues>
        modalProps={{
          title: provEditor.record ? '编辑提供方' : '新增提供方',
          visible: provEditor.visible,
          onCancel: () => setProvEditor({ visible: false, record: null }),
        }}
        formProps={{
          onSubmit: (v) => void handleProviderSubmit(v),
          children: <>
            <Form.Input field="name" label="名称" rules={[{ required: true, message: '请输入提供方名称' }]} showClear />
            <Form.Input field="provider" label="适配名" rules={[{ required: true, message: '请输入 provider 适配名' }]} showClear placeholder="如 openai / deepseek" />
            <Form.Input field="base_url" label="Base URL" rules={[{ required: true, message: '请输入 base_url' }]} showClear placeholder="如 https://api.openai.com/v1" />
            <Form.Input
              field="api_key"
              label="API Key"
              mode="password"
              showClear
              rules={provEditor.record ? [] : [{ required: true, message: '请输入 API Key' }]}
              extraText={provEditor.record ? '留空表示不变更密钥，仅重加密时输入' : '提交后由服务端加密存储，不会回读'}
            />
          </>,
          initValues: provEditor.record
            ? {
              name: provEditor.record.name,
              base_url: provEditor.record.base_url,
              provider: provEditor.record.provider,
              api_key: '',
            }
            : undefined,
        }}
      />


      {/* Model 新增/编辑 Modal（新增时 provider_id 锁定为当前选中项） */}
      <FModalForm<ModelFormValues>
        key={`model-${modelEditor.record?.id ?? 'new'}`}
        modalProps={{
          title: modelEditor.record ? '编辑模型' : '新增模型',
          visible: modelEditor.visible,
          onCancel: () => setModelEditor({ visible: false, record: null }),
          confirmLoading: submitting,
          maskClosable: false,
          width: 420,
        }}
        formProps={{
          onSubmit: (v) => void handleModelSubmit(v),
          initValues: modelEditor.record
            ? {
                model_name: modelEditor.record.model_name,
                input_price: modelEditor.record.input_price ?? 0,
                output_price: modelEditor.record.output_price ?? 0,
                embedding_dim: modelEditor.record.embedding_dim ?? undefined,
              }
            : { model_name: '', input_price: 0, output_price: 0 },
          children: (
            <>
              {!modelEditor.record && (
                <Form.Input
                  field="provider_id"
                  label="所属提供方"
                  disabled
                  initValue={selectedProvider?.name ?? ''}
                />
              )}
              <Form.Input
                field="model_name"
                label="模型名"
                rules={[{ required: true, message: '请输入模型名' }]}
                showClear
                placeholder="如 gpt-4o"
              />
              <Form.InputNumber
                field="input_price"
                label="输入单价（元/M）"
                min={0}
                precision={4}
                showClear
                placeholder="每百万输入 token 的人民币单价，0 = 未定价"
                style={{ width: '100%' }}
              />
              <Form.InputNumber
                field="embedding_dim"
                label="embedding 维度"
                min={1}
                precision={0}
                showClear
                placeholder="仅知识库 embedding 模型需要（支持 1024 / 2048）；chat 模型留空"
                style={{ width: '100%' }}
              />
              <Form.InputNumber
                field="output_price"
                label="输出单价（元/M）"
                min={0}
                precision={4}
                showClear
                placeholder="每百万输出 token 的人民币单价，0 = 未定价"
                style={{ width: '100%' }}
              />
            </>
          ),
        }}
      />
    </div>
  );
};

export default ModelManagePage;