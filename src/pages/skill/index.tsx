// Skill 管理页：列表（Table）/ 网格双视图 + 上传 + 启停 + 可见性 + 详情 + 删除。
// 数据经 skillService（pages 不直接依赖 apis，见架构红线）。决策依据：ADR-013、ADR-008 §3。
// 上传(multipart)/enabled(启停)/visibility(可见性) 由 ADR-013 扩展：openapi 提供对应端点。
import React, { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Descriptions,
  Divider,
  Modal,
  Pagination,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Toast,
  Typography,
} from '@douyinfe/semi-ui';
import { IconGridView, IconListView, IconUpload } from '@douyinfe/semi-icons';
import styles from './index.module.less';
import type { SkillApiDTO, SkillImportStatusDto, SkillTrust, SkillVisibility } from '@/schemas/skill';
import { skillService } from '@/services/skill';
import { FEmpty } from '@/components/f-empty';
import SkillUploadModal from './skill-upload-modal';

const PER_PAGE = 10;

/** zip 导入轮询间隔 / 超时上限（ms）：异步 job 用 GET /skill/import/{id} 轮询终态 */
const IMPORT_POLL_INTERVAL_MS = 2000;
const IMPORT_POLL_TIMEOUT_MS = 120_000;

/** 简易 sleep（轮询等待用） */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 可见性下拉选项（运行时数据，放页面层；schemas 仅维护联合类型，见 ADR-013/计划01） */
const VISIBILITY_OPTIONS: Array<{ label: string; value: SkillVisibility }> = [
  { label: '私有(private)', value: 'private' },
  { label: '租户(tenant)', value: 'tenant' },
  { label: '全局(global)', value: 'global' },
];

/** 信任级别 → Tag 颜色（Semi Tag color 关键字，收窄为字面量联合以匹配 TagColor） */
function trustColor(trust: SkillTrust): 'green' | 'red' | 'blue' | 'grey' {
  switch (trust) {
    case 'trusted':
      return 'green';
    case 'untrusted':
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

const SkillPage: React.FC = () => {
  const [mode, setMode] = useState('grid'); // 视图切换外壳
  const [items, setItems] = useState<SkillApiDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<SkillApiDTO | null>(null); // 详情弹窗
  const [uploadVisible, setUploadVisible] = useState(false); // 上传弹窗显隐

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

  const handleViewDetail = useCallback(async (record: SkillApiDTO) => {
    setDetail({ ...record }); // 先用列表数据即时展示，详情异步刷新覆盖
    try {
      const fresh = await skillService.getById(record.id);
      setDetail(fresh);
    } catch (err) {
      Toast.error(err instanceof Error ? err.message : '加载详情失败');
    }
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
            await loadList();
          } catch (err) {
            Toast.error(err instanceof Error ? err.message : '删除失败');
          }
        },
      });
    },
    [loadList],
  );

  /** 启停二次确认后调 setEnabled；成功刷新列表对齐服务端权威状态 */
  const handleToggleEnabled = useCallback(
    (record: SkillApiDTO, next: boolean) => {
      Modal.confirm({
        title: next ? '启用确认' : '停用确认',
        content: `确定要${next ? '启用' : '停用'} skill「${record.name}」吗？`,
        onOk: async () => {
          try {
            await skillService.setEnabled(record.id, next);
            Toast.success(next ? '已启用' : '已停用');
            if (detail?.id === record.id) setDetail({ ...detail, enabled: next });
            await loadList();
          } catch (err) {
            Toast.error(err instanceof Error ? err.message : '操作失败');
          }
        },
      });
    },
    [loadList, detail],
  );

  /**
   * 上传技能 zip 并轮询到终态：调 skillService.upload 受理（得 job_id），再按间隔轮询 getImportStatus；
   * onStatus 回调反馈 non-final 进度（pending/claimed）供弹窗展示，返回终态（completed/failed）。
   * completed 的成功 Toast 与列表刷新交由 handleImported；failed 由弹窗展示 error_message。
   */
  const handleUpload = useCallback(
    async (
      file: File,
      description: string,
      onStatus?: (s: SkillImportStatusDto) => void,
    ): Promise<SkillImportStatusDto> => {
      const accepted = await skillService.upload(file, description);
      const deadline = Date.now() + IMPORT_POLL_TIMEOUT_MS;
      for (;;) {
        const status = await skillService.getImportStatus(accepted.job_id);
        onStatus?.(status);
        if (status.status === 'completed' || status.status === 'failed') return status;
        if (Date.now() >= deadline) throw new Error('导入处理超时，请稍后在列表中查看');
        await sleep(IMPORT_POLL_INTERVAL_MS);
      }
    },
    [],
  );

  /** 导入成功：关闭弹窗 + Toast + 刷新列表 */
  const handleImported = useCallback(
    async (skillName?: string) => {
      setUploadVisible(false);
      Toast.success(skillName ? `技能「${skillName}」导入成功` : '技能导入成功');
      await loadList();
    },
    [loadList],
  );

  /** 设置可见性：刷新本地详情 + 同步列表 */
  const handleChangeVisibility = useCallback(
    async (id: string, visible: SkillVisibility) => {
      try {
        const fresh = await skillService.setVisibility(id, visible);
        setDetail(fresh);
        Toast.success('可见性已更新');
        await loadList();
      } catch (err) {
        Toast.error(err instanceof Error ? err.message : '更新失败');
      }
    },
    [loadList],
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
            onClick={() => setUploadVisible(true)}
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
            <FEmpty title="暂无 skill。技能由后端从文件系统导入" />
          </div>
        ) : mode === 'grid' ? (
          <div className={styles.gridContainer}>
            {items.map((item) => (
              <div key={item.id} className={styles.gridCard}>
                <div className={styles.gridCardTop}>
                  <Typography.Title heading={6} ellipsis className={styles.gridCardTitle}>
                    {item.name}
                  </Typography.Title>
                  <Space spacing={4}>
                    <Tag color={trustColor(item.trust)}>{item.trust}</Tag>
                    <Switch
                      size="small"
                      checked={item.enabled}
                      aria-label="启停开关"
                      onChange={(checked) => handleToggleEnabled(item, checked)}
                    />
                  </Space>
                </div>
                <div className={styles.gridCardMeta}>
                  <span className={styles.gridCardMetaItem}>v{item.version}</span>
                  <span className={styles.gridCardMetaItem}>{item.author}</span>
                  <span className={styles.gridCardMetaItem}>{item.source}</span>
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
                width: 160,
                render: (_text, record) => (
                  <Space>
                    <Button size="small" theme="borderless" onClick={() => handleViewDetail(record)}>
                      查看详情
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

      <Modal
        title={detail ? `Skill 详情 - ${detail.name}` : 'Skill 详情'}
        visible={!!detail}
        onCancel={() => setDetail(null)}
        footer={null}
        maskClosable
        width={520}
      >
        {detail && (
          <>
            <Descriptions
              row
              size="small"
              data={[
                { key: '名称', value: detail.name },
                { key: '版本', value: detail.version },
                { key: '作者', value: detail.author },
                { key: '来源', value: detail.source },
                { key: '信任级别', value: detail.trust },
                { key: '状态', value: detail.enabled ? '启用' : '停用' },
                { key: '描述', value: detail.description ?? '-' },
                { key: '创建时间', value: formatTime(detail.created_at) },
                { key: '更新时间', value: formatTime(detail.updated_at) },
              ]}
            />
            <div className={styles.detailVisibilityRow}>
              <span className={styles.detailVisibilityLabel}>可见性</span>
              <Select
                value={detail.visibility ?? 'private'}
                optionList={VISIBILITY_OPTIONS}
                onChange={(v) => handleChangeVisibility(detail.id, v as SkillVisibility)}
              />
            </div>
          </>
        )}
      </Modal>

      <SkillUploadModal
        visible={uploadVisible}
        onCancel={() => setUploadVisible(false)}
        onUpload={handleUpload}
        onImported={handleImported}
      />
    </div>
  );
};

export default SkillPage;