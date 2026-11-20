// 知识库管理页：知识库列表（Table）+ 新建（Modal）+ 管理（SideSheet）。
// SideSheet 内含两区：
// - 文档管理：上传 markdown（前端读文件文本直传，入 ingestion 队列）、状态列
//   （uploaded/parsing/chunking/embedding 为中间态，运行时轮询刷新；ready 就绪、
//   failed 可重试、stale 待重建）、重试 / 重建 / 删除操作。
// - Agent 关联：绑定列表 + 选择 agent 绑定（enabled 开关即检索白名单开关）+ 解绑。
// 数据经 kbService（pages 不直接依赖 apis，见架构红线）。决策依据：fac-ai-rs ADR-064。
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Banner,
  Button,
  Divider,
  Form,
  Modal,
  Popconfirm,
  SideSheet,
  Space,
  Switch,
  Select,
  Table,
  Tag,
  Toast,
  Typography,
  Upload,
} from '@douyinfe/semi-ui';
import type { ColumnProps } from '@douyinfe/semi-ui/lib/es/table';
import { IconPlus } from '@douyinfe/semi-icons';
import styles from './index.module.less';
import type {
  KbApiDTO,
  KbBindingDTO,
  KbDocumentDTO,
  KbDocumentStatus,
  KbEmbeddingModelOption,
} from '@/schemas/kb';
import { kbService } from '@/services/kb';
import { agentService } from '@/services/agent';
import { useNavigate } from 'react-router-dom';
import { FEmpty } from '@/components/f-empty';
import FCard from '@/components/f-card';
import FMdIcon from '@/components/f-icon/FMdIcon';

const PER_PAGE = 10;
const MD_ACCEPT = '.md,.markdown,text/markdown,text/plain';
/** 中间态集合：存在中间态文档时页面轮询刷新（2s），全部终态即停 */
const PENDING_STATUSES: KbDocumentStatus[] = ['uploaded', 'parsing', 'chunking', 'embedding'];

/** 状态 → Tag 颜色 / 文案 */
function statusMeta(status: KbDocumentStatus): {
  color: 'green' | 'red' | 'blue' | 'grey';
  text: string;
} {
  switch (status) {
    case 'ready':
      return { color: 'green', text: '已就绪' };
    case 'failed':
      return { color: 'red', text: '失败' };
    case 'uploaded':
      return { color: 'blue', text: '排队中' };
    case 'parsing':
      return { color: 'blue', text: '解析中' };
    case 'chunking':
      return { color: 'blue', text: '切片中' };
    case 'embedding':
      return { color: 'blue', text: '向量化中' };
    default:
      return { color: 'grey', text: status };
  }
}

/** 时间戳 → 本地日期字符串 */
function formatTime(ts: number): string {
  if (!Number.isFinite(ts)) return '-';
  return new Date(ts).toLocaleString();
}

const KbPage: React.FC = () => {
  const navigate = useNavigate();
  // ── 知识库列表 ──
  const [kbs, setKbs] = useState<KbApiDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [createVisible, setCreateVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // ── 管理 SideSheet（文档 + 绑定）──
  const [activeKb, setActiveKb] = useState<KbApiDTO | null>(null);
  const [manageVisible, setManageVisible] = useState(false);
  const [docs, setDocs] = useState<KbDocumentDTO[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [bindings, setBindings] = useState<KbBindingDTO[]>([]);
  const [agentOptions, setAgentOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [embeddingModels, setEmbeddingModels] = useState<KbEmbeddingModelOption[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string>('');
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadKbs = useCallback(async (p: number) => {
    setLoading(true);
    try {
      const res = await kbService.list({ page: p, per_page: PER_PAGE });
      setKbs(res.items);
      setTotal(res.total);
      setPage(p);
    } catch (e) {
      Toast.error(`加载知识库列表失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDocs = useCallback(async (kbId: string) => {
    setDocsLoading(true);
    try {
      const res = await kbService.listDocuments(kbId, { page: 1, per_page: 100 });
      setDocs(res.items);
      return res.items;
    } catch (e) {
      Toast.error(`加载文档列表失败：${e instanceof Error ? e.message : String(e)}`);
      return [];
    } finally {
      setDocsLoading(false);
    }
  }, []);

  const loadBindings = useCallback(async (kbId: string) => {
    try {
      setBindings(await kbService.listBindings(kbId));
    } catch (e) {
      Toast.error(`加载关联列表失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }, []);

  // 中间态轮询：SideSheet 打开且存在中间态文档时每 2s 刷新文档列表
  useEffect(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (!manageVisible || !activeKb) return;
    const hasPending = () => docs.some((d) => PENDING_STATUSES.includes(d.status));
    if (!hasPending()) return;
    pollRef.current = setInterval(() => {
      void loadDocs(activeKb.id);
    }, 2000);
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [manageVisible, activeKb, docs, loadDocs]);

  useEffect(() => {
    // 初始加载延迟一帧再触发，避免在 effect 内同步 setState（react-hooks/set-state-in-effect）；
    // 语义无变化，仅把 loadKbs 的 setLoading 移到 effect 返回之后。
    const timer = window.setTimeout(() => {
      void loadKbs(1);
      agentService
        .listOptions()
        .then(setAgentOptions)
        .catch(() => setAgentOptions([]));
    kbService
      .listEmbeddingModels()
      .then(setEmbeddingModels)
      .catch(() => setEmbeddingModels([]));
    }, 0);
    return () => {
      window.clearTimeout(timer);
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [loadKbs]);

  const openManage = useCallback(
    (kb: KbApiDTO) => {
      setActiveKb(kb);
      setManageVisible(true);
      setSelectedAgentId('');
      setSelectedModelId(kb.embedding_model_id ?? '');
      void loadDocs(kb.id);
      void loadBindings(kb.id);
    },
    [loadDocs, loadBindings],
  );

  const handleCreate = useCallback(
    async (values: { name: string; description?: string }) => {
      setSubmitting(true);
      try {
        await kbService.create({
          name: values.name.trim(),
          description: values.description?.trim() || undefined,
          embedding_model_id: selectedModelId || null,
        });
        setSelectedModelId('');
        Toast.success('知识库已创建');
        setCreateVisible(false);
        await loadKbs(1);
      } catch (e) {
        Toast.error(`创建失败：${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setSubmitting(false);
      }
    },
    [loadKbs],
  );

  const handleModelChange = useCallback(async () => {
    if (!activeKb) return;
    try {
      await kbService.update(activeKb.id, {
        embedding_model_id: selectedModelId || null,
      });
      Toast.success(
        selectedModelId
          ? '已绑定 embedding 模型；换模型后请对存量文档执行「重建向量」'
          : '已清除绑定（回退 [kb] 配置 provider）',
      );
      await loadKbs(page);
    } catch (e) {
      Toast.error(`更新失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }, [activeKb, selectedModelId, loadKbs, page]);

  const handleDeleteKb = useCallback(
    async (kb: KbApiDTO) => {
      try {
        await kbService.remove(kb.id);
        Toast.success('知识库已删除');
        if (activeKb?.id === kb.id) setManageVisible(false);
        await loadKbs(page);
      } catch (e) {
        Toast.error(`删除失败：${e instanceof Error ? e.message : String(e)}`);
      }
    },
    [activeKb, loadKbs, page],
  );

  // 上传 markdown：前端读文本直传（后端按 title 扩展名做同口径校验）
  const handleUploadFile = useCallback(
    async (file: File) => {
      if (!activeKb) return;
      setUploading(true);
      try {
        const content = await file.text();
        await kbService.uploadDocument(activeKb.id, { title: file.name, content });
        Toast.success('已上传，后台处理中');
        await loadDocs(activeKb.id);
      } catch (e) {
        Toast.error(`上传失败：${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setUploading(false);
      }
    },
    [activeKb, loadDocs],
  );

  const handleRetry = useCallback(
    async (doc: KbDocumentDTO) => {
      if (!activeKb) return;
      try {
        await kbService.retryDocument(activeKb.id, doc.id);
        Toast.success('已重新入队');
        await loadDocs(activeKb.id);
      } catch (e) {
        Toast.error(`重试失败：${e instanceof Error ? e.message : String(e)}`);
      }
    },
    [activeKb, loadDocs],
  );

  const handleReembed = useCallback(
    async (doc: KbDocumentDTO) => {
      if (!activeKb) return;
      try {
        await kbService.reembedDocument(activeKb.id, doc.id);
        Toast.success('已标记重建向量');
        await loadDocs(activeKb.id);
      } catch (e) {
        Toast.error(`操作失败：${e instanceof Error ? e.message : String(e)}`);
      }
    },
    [activeKb, loadDocs],
  );

  const handleDeleteDoc = useCallback(
    async (doc: KbDocumentDTO) => {
      if (!activeKb) return;
      try {
        await kbService.removeDocument(activeKb.id, doc.id);
        Toast.success('文档已删除');
        await loadDocs(activeKb.id);
      } catch (e) {
        Toast.error(`删除失败：${e instanceof Error ? e.message : String(e)}`);
      }
    },
    [activeKb, loadDocs],
  );

  const handleBind = useCallback(async () => {
    if (!activeKb || !selectedAgentId) return;
    try {
      await kbService.bindAgent(activeKb.id, { agent_id: selectedAgentId, enabled: true });
      Toast.success('已绑定，agent 即可检索该知识库');
      setSelectedAgentId('');
      await loadBindings(activeKb.id);
    } catch (e) {
      Toast.error(`绑定失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }, [activeKb, selectedAgentId, loadBindings]);

  const handleToggleBinding = useCallback(
    async (binding: KbBindingDTO, enabled: boolean) => {
      if (!activeKb) return;
      try {
        await kbService.bindAgent(activeKb.id, { agent_id: binding.agent_id, enabled });
        await loadBindings(activeKb.id);
      } catch (e) {
        Toast.error(`更新失败：${e instanceof Error ? e.message : String(e)}`);
      }
    },
    [activeKb, loadBindings],
  );

  const handleUnbind = useCallback(
    async (binding: KbBindingDTO) => {
      if (!activeKb) return;
      try {
        await kbService.unbindAgent(activeKb.id, binding.agent_id);
        Toast.success('已解绑');
        await loadBindings(activeKb.id);
      } catch (e) {
        Toast.error(`解绑失败：${e instanceof Error ? e.message : String(e)}`);
      }
    },
    [activeKb, loadBindings],
  );

  // ── 表格列定义 ──

  const kbColumns: ColumnProps<KbApiDTO>[] = [
    {
      title: '知识库',
      dataIndex: 'name',
      render: (_v, r) => (
        <Space>
          <FMdIcon />
          <Typography.Text strong>{r.name}</Typography.Text>
        </Space>
      ),
    },
    { title: '描述', dataIndex: 'description', render: (v) => v || '-' },
    { title: '创建时间', dataIndex: 'created_at', render: (v: number) => formatTime(v) },
    {
      title: '操作',
      dataIndex: 'op',
      render: (_v, r) => (
        <Space>
          <Button size="small" onClick={() => openManage(r)}>
            管理
          </Button>
          <Popconfirm
            title="确认删除该知识库？其文档与 agent 关联将一并删除。"
            onConfirm={() => void handleDeleteKb(r)}
          >
            <Button size="small" type="danger">
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const docColumns: ColumnProps<KbDocumentDTO>[] = [
    {
      title: '文档',
      dataIndex: 'title',
      render: (v, r) => (
        <div className={styles.docTitleCell}>
          <Typography.Text>{v}</Typography.Text>
          {r.stale && (
            <Tag color="orange" size="small">
              待重建
            </Tag>
          )}
        </div>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 130,
      render: (_v, r) => {
        const meta = statusMeta(r.status);
        return (
          <Space>
            <Tag color={meta.color}>{meta.text}</Tag>
            {r.status !== 'failed' && (
              <Typography.Text type="tertiary" size="small">
                {r.chunk_count} 块
              </Typography.Text>
            )}
          </Space>
        );
      },
    },
    {
      title: '失败原因',
      dataIndex: 'error',
      ellipsis: { showTitle: true },
      render: (v) => (v ? <Typography.Text type="danger">{v}</Typography.Text> : '-'),
    },
    { title: '更新时间', dataIndex: 'updated_at', width: 150, render: (v: number) => formatTime(v) },
    {
      title: '操作',
      dataIndex: 'op',
      width: 180,
      render: (_v, r) => (
        <Space>
          {r.status === 'failed' && (
            <Button size="small" onClick={() => void handleRetry(r)}>
              重试
            </Button>
          )}
          {r.status === 'ready' && (
            <Button size="small" onClick={() => void handleReembed(r)}>
              重建向量
            </Button>
          )}
          <Popconfirm title="确认删除该文档？" onConfirm={() => void handleDeleteDoc(r)}>
            <Button size="small" type="danger">
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div className={styles.container}>
      <FCard className={styles.header}>
        <div className={styles.headerLeft}>
          <Typography.Title heading={5} style={{ margin: 0 }}>
            知识库
          </Typography.Title>
          <Typography.Text type="tertiary">
            上传 markdown 文档，后台自动解析 / 切片 / 向量化；与 agent 关联后即可被
            kb_search 检索（未关联的知识库不会进入 agent 上下文）。
          </Typography.Text>
        </div>
        <Button
          theme="solid"
          icon={<IconPlus />}
          onClick={() => setCreateVisible(true)}
        >
          新建知识库
        </Button>
      </FCard>

      <FCard className={styles.content}>
        {kbs.length === 0 && !loading ? (
          <FEmpty description="暂无知识库，点击右上角「新建知识库」开始" />
        ) : (
          <Table<KbApiDTO>
            columns={kbColumns}
            dataSource={kbs}
            loading={loading}
            rowKey="id"
            pagination={{
              currentPage: page,
              pageSize: PER_PAGE,
              total,
              onPageChange: (p) => void loadKbs(p),
            }}
          />
        )}
      </FCard>

      {/* 新建知识库 */}
      <Modal
        title="新建知识库"
        visible={createVisible}
        onCancel={() => setCreateVisible(false)}
        footer={null}
        closeOnEsc
      >
        <Form onSubmit={(values) => void handleCreate(values as { name: string; description?: string })}>
          <Form.Input
            field="name"
            label="名称"
            rules={[{ required: true, message: '请输入名称' }]}
            maxLength={255}
            showClear
          />
          <Form.TextArea
            field="description"
            label="描述"
            maxLength={500}
            showClear
          />
          <Form.Select
            field="embedding_model"
            label="embedding 模型"
            placeholder="从模型库选择（可空 = 用服务端 [kb] 配置）"
            optionList={embeddingModels.map((m) => ({
              value: m.id,
              label: `${m.model_name}（${m.provider_name} · ${m.embedding_dim ?? '?'} 维）`,
            }))}
            onChange={(v) => setSelectedModelId((Array.isArray(v) ? v[0] : v) ?? '')}
            showClear
            filter
          />
          <Space style={{ marginBottom: 12 }}>
            <Typography.Text type="tertiary" size="small">
              支持 1024 / 2048 维 embedding 模型（智谱 Embedding-3 等）
            </Typography.Text>
            <Button size="small" theme="light" onClick={() => navigate('/model')}>
              去模型管理添加
            </Button>
          </Space>
          <Space style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
            <Button onClick={() => setCreateVisible(false)}>取消</Button>
            <Button theme="solid" htmlType="submit" loading={submitting}>
              创建
            </Button>
          </Space>
        </Form>
      </Modal>

      {/* 管理面板：文档 + agent 关联 */}
      <SideSheet
        title={`知识库管理 - ${activeKb?.name ?? ''}`}
        visible={manageVisible}
        onCancel={() => setManageVisible(false)}
        width="70%"
        maskClosable
        closeOnEsc
      >
        <Divider style={{ margin: '4px 0 12px' }}>
          文档管理
        </Divider>
        <div className={styles.uploadRow}>
          <Upload
            accept={MD_ACCEPT}
            action={''}
            beforeUpload={() => false}
            onFileChange={(files: File[]) => {
              const f = files?.[0];
              if (f) void handleUploadFile(f);
            }}
            disabled={uploading || !activeKb}
            dragMainText="点击或拖拽 markdown 文件到此处"
            dragSubText="一期仅支持 .md / .markdown，上传后自动解析 / 切片 / 向量化"
            draggable
          />
        </div>
        {docs.length === 0 && !docsLoading ? (
          <FEmpty description="暂无文档，上传第一个 markdown 文件" />
        ) : (
          <Table<KbDocumentDTO>
            columns={docColumns}
            dataSource={docs}
            loading={docsLoading}
            rowKey="id"
            pagination={false}
            size="small"
          />
        )}

        <Divider style={{ margin: '20px 0 12px' }}>
          embedding 模型
        </Divider>
        <div className={styles.bindRow}>
          <Select
            placeholder="从模型库选择 embedding 模型"
            optionList={embeddingModels.map((m) => ({
              value: m.id,
              label: `${m.model_name}（${m.provider_name} · ${m.embedding_dim ?? '?'} 维）`,
            }))}
            value={selectedModelId || undefined}
            onChange={(v) => setSelectedModelId((Array.isArray(v) ? v[0] : v) ?? '')}
            filter
            style={{ width: 320 }}
            showClear
          />
          <Button theme="solid" onClick={() => void handleModelChange()}>
            保存绑定
          </Button>
          <Button theme="light" onClick={() => navigate('/model')}>
            去模型管理添加
          </Button>
        </div>
        <Banner
          type="info"
          closeIcon={null}
          description="换绑模型后，存量文档需执行「重建向量」才会用新模型重新向量化；一期支持 1024 / 2048 维。"
          className={styles.bindBanner}
        />

        <Divider style={{ margin: '20px 0 12px' }}>
          Agent 关联
        </Divider>
        <Banner
          type="info"
          closeIcon={null}
          description="仅已关联且启用的知识库会进入对应 agent 的检索范围（kb_search 工具）；解除关联或停用后立即生效。"
          className={styles.bindBanner}
        />
        <div className={styles.bindRow}>
          <Select
            placeholder="选择要绑定的 agent"
            optionList={agentOptions}
            value={selectedAgentId || undefined}
            onChange={(v) => setSelectedAgentId((Array.isArray(v) ? v[0] : v) ?? '')}
            filter
            style={{ width: 260 }}
            showClear
          />
          <Button theme="solid" disabled={!selectedAgentId} onClick={() => void handleBind()}>
            绑定
          </Button>
        </div>
        {bindings.length === 0 ? (
          <Typography.Text type="tertiary">暂无关联 agent</Typography.Text>
        ) : (
          <div className={styles.bindingList}>
            {bindings.map((b) => {
              const label =
                agentOptions.find((o) => o.value === b.agent_id)?.label ?? b.agent_id;
              return (
                <div className={styles.bindingItem} key={b.id}>
                  <Typography.Text>{label}</Typography.Text>
                  <Space>
                    <Typography.Text type="tertiary" size="small">
                      {b.enabled ? '已启用' : '已停用'}
                    </Typography.Text>
                    <Switch
                      checked={b.enabled}
                      onChange={(v) => void handleToggleBinding(b, v)}
                      size="small"
                    />
                    <Popconfirm
                      title="确认解除该 agent 的关联？"
                      onConfirm={() => void handleUnbind(b)}
                    >
                      <Button size="small" type="danger">
                        解绑
                      </Button>
                    </Popconfirm>
                  </Space>
                </div>
              );
            })}
          </div>
        )}
      </SideSheet>
    </div>
  );
};

export default KbPage;
