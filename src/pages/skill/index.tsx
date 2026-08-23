// Skill 管理页：列表（Table）/ 网格双视图 + 详情 + 删除。
// 数据经 skillService（pages 不直接依赖 apis，见架构红线）。决策依据：ADR-008 §3。
// 无「新增/启停」：openapi 无 skill create/enable 端点（skill 由文件系统导入），enabled 仅只读展示。
import React, { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Descriptions,
  Divider,
  Modal,
  Pagination,
  Select,
  Space,
  Table,
  Tag,
  Toast,
  Typography,
} from '@douyinfe/semi-ui';
import { IconGridView, IconListView } from '@douyinfe/semi-icons';
import styles from './index.module.less';
import type { SkillApiDTO, SkillTrust } from '@/schemas/skill';
import { skillService } from '@/services/skill';
import { FEmpty } from '@/components/f-empty';

const PER_PAGE = 10;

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

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <Typography.Title heading={5}>Skill-技能</Typography.Title>
        <Space>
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
                    <Tag color={item.enabled ? 'green' : 'grey'}>{item.enabled ? '启用' : '停用'}</Tag>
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
                  <Tag color={record.enabled ? 'green' : 'grey'}>{record.enabled ? '启用' : '停用'}</Tag>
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
        )}
      </Modal>
    </div>
  );
};

export default SkillPage;