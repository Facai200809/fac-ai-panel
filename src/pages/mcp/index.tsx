// MCP 管理页：列表（Table）/ 新增（Modal + Form）/ 删除（二次确认）。
// 数据经 mcpService（pages 不直接依赖 apis，见架构红线）。决策依据：ADR-007 §3。
import React, { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Col,
  Divider,
  Form,
  Modal,
  Pagination,
  Row,
  Select,
  SideSheet,
  Space,
  Switch,
  Table,
  Tag,
  Toast,
  Typography,
} from '@douyinfe/semi-ui';
import { IconGridView, IconListView, IconPlus } from '@douyinfe/semi-icons';
import styles from './index.module.less';
import type { McpApiDTO, CreateMcpRequest } from '@/schemas/mcp';
import { mcpService } from '@/services/mcp';
import { FSidesheetForm } from '@/components/f-sidesheet-form';
import FCard from '@/components/f-card';
import type { optionRenderProps } from '@douyinfe/semi-ui/lib/es/select';

const PER_PAGE = 10;

/** 状态 → 展示文案（后端枚举未约束，覆盖已知值，未知回退原文） */
function statusText(status: string): string {
  switch (status) {
    case 'connected':
      return '已连接';
    case 'error':
      return '异常';
    case 'creating':
      return '创建中';
    default:
      return status;
  }
}

/** 状态 → Tag 颜色（Semi Tag color 关键字，收窄为字面量联合以匹配 TagColor） */
function statusColor(status: string): 'green' | 'red' | 'blue' | 'grey' {
  switch (status) {
    case 'connected':
      return 'green';
    case 'error':
      return 'red';
    case 'creating':
      return 'blue';
    default:
      return 'grey';
  }
}

const McpPage: React.FC = () => {
  const [mode, setMode] = useState('grid'); // 视图切换外壳（本期不联动数据）
  const [items, setItems] = useState<McpApiDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [visible, setVisible] = useState(false); // 新增弹窗
  const [formKey, setFormKey] = useState(0); // 每次打开弹窗自增，强制重挂 Form 以清空上次输入
  const [submitting, setSubmitting] = useState(false);
  const [detail, setDetail] = useState<McpApiDTO | null>(null);
  const [detailVisible, setDetailVisible] = useState(false);

  const handleDetail = useCallback((record: McpApiDTO) => {
    setDetail(record);
    setDetailVisible(true);
  }, []);

  const loadList = useCallback(async (targetPage?: number) => {
    const p = targetPage ?? page;
    setLoading(true);
    try {
      const res = await mcpService.list({ page: p, per_page: PER_PAGE });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      Toast.error(err instanceof Error ? err.message : '加载列表失败');
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    // 初始加载延迟一帧再触发，避免在 effect 内同步 setState（react-hooks/set-state-in-effect）；
    // 语义无变化，仅把 loadList 的 setLoading 移到 effect 返回之后。
    const timer = window.setTimeout(() => {
      void loadList();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadList]);

  const openCreate = () => {
    setFormKey((k) => k + 1);
    setVisible(true);
  };

  const handleCreate = async (values: CreateMcpRequest) => {
    setSubmitting(true);
    try {
      await mcpService.create(values);
      Toast.success('MCP server 注册成功');
      setVisible(false);
      setPage(1);
      await loadList(1);
    } catch (err) {
      // 创建即连接测试，失败展示后端错误，不假成功（弹窗不关，输入保留）
      Toast.error(err instanceof Error ? err.message : '注册失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = useCallback(
    (record: McpApiDTO) => {
      Modal.confirm({
        title: '删除确认',
        content: `确定要删除 MCP server「${record.name}」吗？`,
        onOk: async () => {
          try {
            await mcpService.remove(record.id);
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

  // 启停：Switcher 切换触发 enable/disable；成功或失败均刷新列表以对齐服务端权威状态
  const handleToggle = useCallback(
    async (record: McpApiDTO, checked: boolean) => {
      try {
        await (checked ? mcpService.enable(record.id) : mcpService.disable(record.id));
        Toast.success(checked ? '已启用' : '已停用');
        await loadList();
      } catch (err) {
        Toast.error(err instanceof Error ? err.message : '操作失败');
        await loadList();
      }
    },
    [loadList],
  );

  // 重新握手：触发后端连接测试并刷新状态
  const handleInspect = useCallback(
    async (record: McpApiDTO) => {
      try {
        await mcpService.inspect(record.id);
        Toast.success('已重新握手');
        await loadList();
      } catch (err) {
        Toast.error(err instanceof Error ? err.message : '握手失败');
      }
    },
    [loadList],
  );



  const gridContent = () => <div className={styles.gridContainer}>
    {items.map((item) => (
      <div key={item.id} onClick={() => handleDetail(item)}>
        <FCard
          key={`card-${item.id}`}
          title={item.name}
          style={{ cursor: 'pointer' }}
          headerExtraContent={
            <Space>
              <Tag color={statusColor(item.status)}>{statusText(item.status)}</Tag>
              <Divider layout='vertical' />
              <Switch
                checked={item.enabled}
                size="small"
                onChange={(v) => void handleToggle(item, v)}
              />
            </Space>
          }
        >
          <div className={styles.gridCardContent}>
            <div className={styles.gridCardEndpoint} title={item.endpoint}>{item.endpoint}</div>
            {item.description && <div className={styles.gridCardDesc}>{item.description}</div>}
            <Space style={{ justifyContent: 'flex-end', marginTop: '8px' }}>
              <Tag color={'amber'}>{item.transport}</Tag>
              <Tag color={'violet'}>{item.auth_type}</Tag>
            </Space>
          </div>
        </FCard>
      </div>
    ))}
  </div>

  const listContent = () => {

    const cols = [
      { title: '名称', dataIndex: 'name' },
      { title: '端点', dataIndex: 'endpoint' },
      { title: '传输', dataIndex: 'transport', width: 80 },
      { title: '认证', dataIndex: 'auth_type', width: 100 },
      {
        title: '启用',
        dataIndex: 'enabled',
        width: 80,
        render: (_text: string, record: McpApiDTO) => (
          <Switch
            checked={record.enabled}
            size="small"
            onChange={(v) => void handleToggle(record, v)}
          />
        ),
      },
      {
        title: '状态',
        dataIndex: 'status',
        width: 90,
        render: (_text: string, record: McpApiDTO) => (
          <Tag color={statusColor(record.status)}>{statusText(record.status)}</Tag>
        ),
      },
      {
        title: 'last_error',
        dataIndex: 'last_error',
        render: (_text: string, record: McpApiDTO) =>
          record.status === 'error' && record.last_error ? record.last_error : '-',
      },
      {
        title: '操作',
        dataIndex: 'op',
        width: 160,
        render: (_text: string, record: McpApiDTO) => (
          <Space>
            <Button size="small" theme="borderless" onClick={() => handleInspect(record)}>
              重新握手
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
    ]

    return <div className={styles.listContainer}>

      <Table<McpApiDTO>
        columns={cols}
        dataSource={items}
        rowKey="id"
        loading={loading}
        pagination={false}
      />
    </div>

  }

  const renderOptionItem = (renderProps: optionRenderProps) => {
    const { label, desc, onClick, onMouseEnter } = renderProps;
    return (
      <div style={{ padding: 16, width: "100%", cursor: 'pointer' }} className={styles.customOptionBox} onClick={e => onClick && onClick(e)} onMouseEnter={e => onMouseEnter && onMouseEnter(e)}>
        <Space vertical align='start'>
          <Typography.Text strong>{label}</Typography.Text>
          <Typography.Text type="tertiary">{desc}</Typography.Text>
        </Space>
      </div>
    )
  }

  return (
    <div className={styles.container}>

      {/* header 顶部标题与操作栏 */}

      <div className={styles.header}>
        <Typography.Title heading={5}>MCP-拓展工具</Typography.Title>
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

      {/* content 内容区域 */}

      <div className={styles.content}>
        {mode === 'grid' ? gridContent() : listContent()}
        {total > PER_PAGE && (
          <Pagination
            total={total}
            pageSize={PER_PAGE}
            currentPage={page}
            onPageChange={(p) => setPage(p)}
          />
        )}
      </div>

      <FSidesheetForm<CreateMcpRequest>
        key={formKey}
        submitting={submitting}
        sideSheetProps={{
          title: '新增 MCP server',
          visible,
          onCancel: () => setVisible(false),
          maskClosable: false,
        }}
        formProps={{
          onSubmit: (v) => void handleCreate(v),
          children: (
            <>
              <Divider>基础配置</Divider>
              <Row gutter={12}>
                <Col span={12}>
                  <Form.Input
                    field="name"
                    label="名称"
                    rules={[{ required: true, message: '请输入名称' }]}
                    showClear
                  />
                </Col>
                <Col span={12}>
                  <Form.Select
                    field="transport"
                    label="传输协议"
                    optionList={[
                      { label: '自动检测', value: 'auto', desc: '运行时自检测，兼容存量未知值' },
                      { label: 'Streamable HTTP', value: 'streamable_http', desc: 'POST 驱动，强制，不探测' },
                      { label: 'Legacy SSE', value: 'sse', desc: 'GET 事件流 + POST 消息端点，强制，不探测' },
                    ]}
                    renderOptionItem={renderOptionItem}
                    style={{ width: '100%' }}
                    rules={[{ required: true, message: '请选择传输协议' }]}
                  />

                </Col>
              </Row>

              <Form.Input
                field="endpoint"
                label="端点"
                rules={[{ required: true, message: '请输入端点' }]}
                showClear
                placeholder="http(s) 端点"
                extraText="提交后连接测试通过即注册成功"
              />

              <Form.TextArea field="description" label="描述" showClear/>

              <Divider style={{ margin: '12px 0' }}>认证信息</Divider>
              <Row gutter={12}>
                <Col span={12}>
                  <Form.Select
                    field="auth_type"
                    label="认证类型"
                    optionList={[
                      { label: '无认证', value: 'none', desc: '无需认证' },
                      { label: 'Bearer token', value: 'bearer', desc: 'Authorization: Bearer <secret>' },
                      { label: 'API key', value: 'api_key', desc: 'Authorization: ApiKey <secret>' },
                    ]}
                    renderOptionItem={renderOptionItem}
                    style={{ width: '100%' }}
                    rules={[{ required: true, message: '请选择传输协议' }]}
                  />
                </Col>
                <Col span={12}>
                  <Form.Input
                    field="auth_secret"
                    label="认证密钥"
                    showClear
                    mode="password"
                    placeholder="仅提交时使用，不回读"
                  />
                </Col>
              </Row>
            </>
          ),
        }}
      />

      <SideSheet
        title={`MCP server 详情 - ${detail?.name}`}
        visible={detailVisible}
        onCancel={() => setDetailVisible(false)}
        maskClosable
        width={'60%'}
        closeOnEsc
        footer={<Space style={{ width: '100%' }}>
          <Button block theme="solid" onClick={() => detail && handleInspect(detail)}>
            重新握手
          </Button>
          <Button style={{ width: '30%' }} theme="solid" type="danger" onClick={() => detail && handleDelete(detail)}>
            删除
          </Button>
        </Space>}
      >
        <Divider style={{ margin: '12px 0' }} >端点</Divider>
        <Typography.Text>{detail?.endpoint}</Typography.Text>
        <Divider style={{ margin: '12px 0' }}>描述</Divider>
        <Typography.Text>{detail?.description}</Typography.Text>
        <Divider style={{ margin: '12px 0' }}>工具</Divider>
        {
          detail?.tools?.map((tool) => (
            <div className={styles.toolItem} key={tool.name}>
              <Tag color='violet'>{tool.name}</Tag>
              <Typography.Text type="tertiary">{tool.description}</Typography.Text>
            </div>
          ))
        }

      </SideSheet>
    </div>
  );
};

export default McpPage;