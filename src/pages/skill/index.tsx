// Skill 管理页：列表（Table）/ 网格双视图 + 新增/编辑统一表单 + 删除。
// 核心交互：右侧滑出的 SideSheet 面板承担两类操作，共用同一套元数据表单字段
// （name/description/version/author/trust_level/visibility/allowed_tools）：
// - 点「上传技能」→ create 模式：选 zip → 预览解析(preview) 回填表单 → 二次编辑确认 → 提交 create 落库。
// - 点网格卡片 → edit 模式：initValues 回显清单 → 提交 update 更新元数据（缺省字段不更新）。
// 启停走独立 enable|disable 端点；可见性含于统一表单（edit 走 update.visibility，create 走 create.visibility）。
// 数据经 skillService（pages 不直接依赖 apis，见架构红线）。决策依据：ADR-013、ADR-008 §3。
// POST /skill/upload 已废弃，新增走「preview → create」；接口见 docs/external/openapi.yaml。
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { FormApi } from '@douyinfe/semi-ui/lib/es/form';
import {
  Button,
  Col,
  Divider,
  Form,
  Modal,
  Pagination,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  TagGroup,
  Toast,
  Typography,
  Upload,
} from '@douyinfe/semi-ui';
import { IconGridView, IconListView, IconUpload } from '@douyinfe/semi-icons';
import styles from './index.module.less';
import type {
  SkillApiDTO,
  SkillPreviewResponse,
  SkillTrust,
  SkillVisibility,
} from '@/schemas/skill';
import { skillService } from '@/services/skill';
import { FEmpty } from '@/components/f-empty';
import FCard from '@/components/f-card';
import { FSidesheetForm } from '@/components/f-sidesheet-form';

const PER_PAGE = 10;
const ZIP_ACCEPT = '.zip,application/zip';

/** 可见性下拉选项（运行时数据，放页面层；schemas 仅维护联合类型，见 ADR-013/计划01） */
const VISIBILITY_OPTIONS: Array<{ label: string; value: SkillVisibility }> = [
  { label: '私有(private)', value: 'private' },
  { label: '租户(tenant)', value: 'tenant' },
  { label: '全局(global)', value: 'global' },
];

/** 信任级下拉选项（openapi SkillTrustLevel：high | medium | low） */
const TRUST_OPTIONS: Array<{ label: string; value: SkillTrust }> = [
  { label: '高(high)', value: 'high' },
  { label: '中(medium)', value: 'medium' },
  { label: '低(low)', value: 'low' },
];

/** 信任级别 → Tag 颜色（high=绿 / medium=蓝 / low=红，对齐 openapi 枚举） */
function trustColor(trust: SkillTrust): 'green' | 'red' | 'blue' | 'grey' {
  switch (trust) {
    case 'high':
      return 'green';
    case 'low':
      return 'red';
    default:
      return 'blue';
  }
}

/** 时间戳 → 本地日期字符串 */
function formatTime(ts: number): string {
  if (!Number.isFinite(ts)) return '-';
  return new Date(ts).toLocaleString();
}

/** 统一元数据表单值（create / edit 共用，对应 openapi 请求字段） */
interface PanelValues {
  name: string;
  description?: string;
  version?: string;
  author?: string;
  /** 表单内字段名用 trust，提交时映射为请求体 trust_level */
  trust?: SkillTrust;
  visibility?: SkillVisibility;
  allowed_tools?: string[];
}

/** 由 preview 响应 / 已有 record 组装表单 initValues */
function valuesFromParts(p: {
  name?: string;
  description?: string | null;
  version?: string;
  author?: string;
  trust?: SkillTrust | null;
  visibility?: SkillVisibility;
  allowed_tools?: string[] | null;
}): PanelValues {
  return {
    name: p.name ?? '',
    description: p.description ?? '',
    version: p.version ?? '0.0.0',
    author: p.author ?? 'unknown',
    trust: p.trust ?? 'medium',
    visibility: p.visibility ?? 'tenant',
    allowed_tools: p.allowed_tools ?? [],
  };
}

/** 侧滑面板状态：create=上传新技能；edit=查看/编辑已有 skill；null=关闭 */
type PanelState = { mode: 'create' } | { mode: 'edit'; record: SkillApiDTO } | null;

const SkillPage: React.FC = () => {
  const [mode, setMode] = useState('grid'); // 视图切换外壳
  const [items, setItems] = useState<SkillApiDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  /** 面板当前模式与记录（唯一驱动面板显隐与内容） */
  const [panel, setPanel] = useState<PanelState>(null);
  /** create 模式下 preview 解析结果（回填表单） */
  const [preview, setPreview] = useState<SkillPreviewResponse | null>(null);
  /** 面板提交 loading */
  const [submitting, setSubmitting] = useState(false);
  /** 统一表单 formApi：preview 解析结果经其注入（initValues 仅初始化一次，后续回填需 setValues） */
  const formApiRef = useRef<FormApi<PanelValues> | null>(null);

  const handleFormApiReady = useCallback((api: FormApi<PanelValues>) => {
    formApiRef.current = api;
  }, []);

  const loadList = useCallback(
    async (targetPage?: number) => {
      const p = targetPage ?? page;
      setLoading(true);
      try {
        const res = await skillService.list({ page: p, per_page: PER_PAGE });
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

  const closePanel = useCallback(() => {
    setPanel(null);
    setPreview(null);
  }, []);

  const handleDelete = useCallback(
    (record: SkillApiDTO) => {
      Modal.confirm({
        title: '删除确认',
        content: `确定要删除 skill「${record.name}」吗？删除将同时移除其文件目录。`,
        onOk: async () => {
          try {
            await skillService.remove(record.id);
            Toast.success('已删除');
            closePanel();
            await loadList();
          } catch (err) {
            Toast.error(err instanceof Error ? err.message : '删除失败');
          }
        },
      });
    },
    [loadList, closePanel],
  );

  /** 列表内启停：弹出确认后走 enable|disable 独立端点 */
  const handleToggleEnabled = useCallback(
    (record: SkillApiDTO, next: boolean) => {
      Modal.confirm({
        title: next ? '启用确认' : '停用确认',
        content: `确定要${next ? '启用' : '停用'} skill「${record.name}」吗？`,
        onOk: async () => {
          try {
            await skillService.setEnabled(record.id, next);
            Toast.success(next ? '已启用' : '已停用');
            await loadList();
          } catch (err) {
            Toast.error(err instanceof Error ? err.message : '操作失败');
          }
        },
      });
    },
    [loadList],
  );

  /** 选中 zip 即触发预览解析并回填表单（POST /skill/preview，落盘到技能目录）；编辑场景传 update_skill_id 以覆盖目录 */
  const handleFilePreview = useCallback(
    async (file: File) => {
      setSubmitting(true);
      try {
        const updateSkillId = panel?.mode === 'edit' ? panel.record.id : undefined;
        const res = await skillService.preview(file, updateSkillId ? { updateSkillId } : undefined);
        setPreview(res);
        // initValues 只在 Form 首次挂载时生效，preview 结果用 formApi.setValues 注入回填
        formApiRef.current?.setValues(
          valuesFromParts({
            name: res.name,
            description: res.description,
            version: res.version,
            author: res.author,
            trust: res.trust_level,
            visibility: res.visibility,
            allowed_tools: res.allowed_tools,
          }),
        );
        Toast.success('解析成功，已回填表单');
      } catch (err) {
        Toast.error(err instanceof Error ? err.message : '解析失败');
      } finally {
        setSubmitting(false);
      }
    },
    [panel],
  );

  /** create 模式提交：调 create 落库（接收 preview 回填/表单调整后的元数据 + base_dir） */
  const handleCreate = useCallback(
    async (values: PanelValues) => {
      if (!preview?.base_dir) {
        Toast.error('请先上传并解析 zip 包');
        return;
      }
      setSubmitting(true);
      try {
        const created = await skillService.create({
          name: values.name,
          description: values.description ?? '',
          trust_level: values.trust ?? 'medium',
          version: values.version || '0.0.0',
          author: values.author || 'unknown',
          visibility: values.visibility ?? 'tenant',
          allowed_tools: values.allowed_tools,
          base_dir: preview.base_dir,
        });
        Toast.success(`技能「${created.name}」创建成功`);
        closePanel();
        await loadList();
      } catch (err) {
        Toast.error(err instanceof Error ? err.message : '创建失败');
      } finally {
        setSubmitting(false);
      }
    },
    [loadList, closePanel, preview],
  );

  /** edit 模式提交：调 update 更新元数据（缺省字段不更新）；仅当编辑重传 zip 解析过后才带 base_dir */
  const handleUpdate = useCallback(
    async (record: SkillApiDTO, values: PanelValues) => {
      setSubmitting(true);
      try {
        const updated = await skillService.update(record.id, {
          name: values.name || null,
          description: values.description || null,
          trust_level: values.trust ?? null,
          version: values.version || null,
          author: values.author || null,
          visibility: values.visibility ?? null,
          allowed_tools: values.allowed_tools,
          base_dir: preview?.base_dir ?? null,
        });
        Toast.success(`技能「${updated.name}」已更新`);
        closePanel();
        await loadList();
      } catch (err) {
        Toast.error(err instanceof Error ? err.message : '更新失败');
      } finally {
        setSubmitting(false);
      }
    },
    [loadList, closePanel, preview],
  );

  /** 点网格卡片 → edit 面板 */
  const openFromCard = (record: SkillApiDTO) => setPanel({ mode: 'edit', record });

  /** 面板提交分发：create 提交落库；edit 走 update */
  const handleSubmit = (values: PanelValues) => {
    if (panel?.mode === 'edit') {
      void handleUpdate(panel.record, values);
    } else {
      void handleCreate(values);
    }
  };

  /** create 面板 initValues：优先用 preview 回填结果，否则空表单 */
  const createInitValues: PanelValues = preview
    ? valuesFromParts({
      name: preview.name,
      description: preview.description,
      version: preview.version,
      author: preview.author,
      trust: preview.trust_level,
      visibility: preview.visibility,
      allowed_tools: preview.allowed_tools,
    })
    : valuesFromParts({});

  /** panel 唯一 key（edit 用记录 id，create 固定；preview 回填走 formApi.setValues，不需重挂载） */
  const panelKey = panel
    ? panel.mode === 'edit'
      ? `edit-${panel.record.id}`
      : 'create'
    : 'closed';

  const gridContent = () => (
    <div className={styles.gridContainer}>
      {items.map((item) => (
        <div key={item.id} onClick={() => openFromCard(item)} className={styles.gridCardWrap}>
          <FCard
            style={{ cursor: 'pointer' }}
            title={item.name}
            headerExtraContent={
              <Space spacing={'loose'}>
                <Tag color={trustColor(item.trust)}>{item.trust}</Tag>
                <Switch checked={item.enabled} size="small" onChange={(checked) => handleToggleEnabled(item, checked)} />
              </Space>
            }
          >
            <div className={styles.gridCardContent}>
              <div className={styles.gridCardDesc}>
                {item.description || <span className={styles.gridCardEmptyDesc}>暂无描述</span>}
              </div>
              <TagGroup
                style={{ marginTop: 16, textAlign: 'right' }}
                tagList={[
                  { children: item.trust, color: trustColor(item.trust), size: 'small' },
                  { children: item.version, color: 'indigo', size: 'small' },
                  { children: item.source, color: 'violet', size: 'small' },
                ]}
                size='small'
              />
            </div>
          </FCard>
        </div>
      ))}
    </div>
  );

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <Typography.Title heading={5}>Skill-技能</Typography.Title>
        <Space>
          <Select size="small" prefix="租户筛选" style={{ width: 300 }} placeholder="本期暂不联动" />
          <Divider layout="vertical" />
          <Button
            size="small"
            icon={<IconUpload size="small" />}
            onClick={() => {
              setPanel({ mode: 'create' });
              setPreview(null);
            }}
          >
            上传技能
          </Button>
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
            <FEmpty title="暂无 skill。可点击右上角「上传技能」导入 zip 包" />
          </div>
        ) : mode === 'grid' ? (
          gridContent()
        ) : (
          <div className={styles.listContainer}>
            <Table<SkillApiDTO>
              columns={[
                { title: '名称', dataIndex: 'name' },
                { title: '版本', dataIndex: 'version', width: 90 },
                { title: '作者', dataIndex: 'author', width: 120 },
                { title: '来源', dataIndex: 'source', width: 160 },
                {
                  title: '信任',
                  dataIndex: 'trust',
                  width: 100,
                  render: (_text, record) => <Tag color={trustColor(record.trust)}>{record.trust}</Tag>,
                },
                {
                  title: '启用',
                  dataIndex: 'enabled',
                  width: 80,
                  render: (_text, record) => (
                    <Switch
                      size="small"
                      checked={record.enabled}
                      aria-label="启停开关"
                      onChange={(checked) => handleToggleEnabled(record, checked)}
                    />
                  ),
                },
                {
                  title: '创建时间',
                  dataIndex: 'created_at',
                  width: 170,
                  render: (_text, record) => formatTime(record.created_at),
                },
                {
                  title: '操作',
                  dataIndex: 'op',
                  width: 120,
                  render: (_text, record) => (
                    <Button size="small" theme="borderless" onClick={() => openFromCard(record)}>
                      详情
                    </Button>
                  ),
                },
              ]}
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

      {/* 统一新增/编辑 SideSheet 面板 */}
      <FSidesheetForm<PanelValues>
        key={panelKey}
        submitting={submitting}
        onFormApiReady={handleFormApiReady}
        sideSheetProps={{
          title:
            panel?.mode === 'edit'
              ? `编辑 Skill · ${panel.record.name}`
              : preview
                ? `新建 Skill · ${preview.name}`
                : '上传技能',
          visible: !!panel,
          onCancel: closePanel,
          maskClosable: true,
        }}
        formProps={{
          onSubmit: handleSubmit,
          initValues:
            panel?.mode === 'edit' && panel.record
              ? valuesFromParts({
                name: panel.record.name,
                description: panel.record.description,
                version: panel.record.version,
                author: panel.record.author,
                trust: panel.record.trust,
                visibility: panel.record.visibility,
                allowed_tools: panel.record.allowed_tools,
              })
              : createInitValues,
          children: (
            <>
              {/* create 模式：上传并解析（必填）；edit 模式：可选重传解析回填 */}
              <Divider style={{ margin: '16px 0' }}>
                {panel?.mode === 'edit' ? '上传并解析（可选）' : '上传并解析'}
              </Divider>
              <div className={styles.dropZone}>
                <Upload
                  accept={ZIP_ACCEPT}
                  action={''}
                  beforeUpload={() => false}
                  onChange={(data: { fileList: Array<{ fileInstance?: File }> }) => {
                    const f = data.fileList?.[0]?.fileInstance ?? null;
                    setPreview(null);
                    if (f) void handleFilePreview(f);
                  }}
                  dragMainText="点击或拖拽 zip 到此处"
                  dragSubText="选择本地技能 zip 包（单个 .zip 文件），选中后自动解析回填"
                  draggable
                  disabled={submitting}
                />
              </div>
              {preview && (
                <div className={styles.previewHint}>
                  已解析 {preview.file_count} 个文件，以下字段已由 SKILL.md 回填，可编辑后提交。
                </div>
              )}

              {/* 统一元数据表单：create/update 共用同一套字段 */}
              <Divider style={{ margin: '16px 0' }}>
                元数据
              </Divider>
              <Form.Input field="name" label="名称" rules={[{ required: true, message: '请输入名称' }]} />
              <Row gutter={12}>
                <Col span={12}>
                  <Form.Input field="version" label="版本" />
                </Col>
                <Col span={12}>
                  <Form.Input field="author" label="作者" />
                </Col>
              </Row>
              <Form.TextArea
                field="description"
                label="描述"
                maxLength={1024}
                rows={6}
                style={{ marginBottom: 12 }}
              />
              <Form.TagInput
                field="allowed_tools"
                label="允许的工具白名单"
                placeholder="输入后回车添加（可选）"
              />
              <Row gutter={12}>
                <Col span={12}>
                  <Form.Select field="trust" label="信任级" optionList={TRUST_OPTIONS} style={{ width: '100%' }} />
                </Col>
                <Col span={12}>
                  <Form.Select
                    field="visibility"
                    label="可见性"
                    optionList={VISIBILITY_OPTIONS}
                    style={{ width: '100%' }}
                  />
                </Col>
              </Row>
            </>
          ),
        }}
        onDelete={() => panel?.mode === 'edit' && panel.record && handleDelete(panel.record)}
        hasDelete={panel?.mode === 'edit'}
      />
    </div>
  );
};

export default SkillPage;