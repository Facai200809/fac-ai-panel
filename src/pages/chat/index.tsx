// chat 页面：FAiChat 流式对话（左）+ 会话历史 List（右）。
// pages 负责：从 auth-store 取 token → 经 service 构造含鉴权的 ChatAgentSurface → 注入 FAiChat；
//            历史区用 Semi List 渲染会话切换；切换/刷新会话时从 store 读历史消息适配后以 syncedMessages 注入。
// 草稿态（ADR-006）：点「新建会话」零后端调用；首条消息时 agent 惰性建会话并回调 registerConversation。
// 决策依据：ADR-003、ADR-004 §7、ADR-006、spec/chat.md。
import React, { useEffect, useMemo, useCallback, useState } from 'react';
import { List, Empty, Spin, Typography, Toast, Space, Button, Divider, Modal, Input } from '@douyinfe/semi-ui';
import styles from './index.module.less';
import FCard from '@/components/f-card';
import FAiChat from '@/components/f-ai-chat';
import { ArtifactCardItem } from '@/components/f-ai-chat/renderers/artifact-renderer';
import { chatService } from '@/services/chat';
import { modelService } from '@/services/model';
import { agentService } from '@/services/agent';
import type { ModelSelectOption } from '@/schemas/model';
import type { AgentSelectOption } from '@/schemas/agent-management';
import { useChatStore } from '@/stores/chat';
import { useAuthStore } from '@/stores/auth';
import type { Artifact, Conversation, ConversationStatus } from '@/schemas/chat';
import { adaptMessages } from './adapt-messages';
import {
    IconComment, IconDelete, IconEdit, IconFolderOpen, IconHistory, IconMinusCircle, IconPlus, IconSpin, IconUploadError,
} from '@douyinfe/semi-icons';
import { NewConversationEmpty } from '@/components/f-empty';

const ChatPage: React.FC = () => {
    // ── chat store ──
    const {
        conversations,
        activeConversationId,
        chatKey,
        loadingConversations,
        messages,
        loadingMessages,
        loadConversations,
        selectConversation,
        createConversation,
        registerConversation,
        refreshMessages,
        refreshConversation,
        renameConversation,
        updateConversationModelId,
        deleteConversation,
    } = useChatStore();

    const currentConversation = conversations.find((c) => c.id === activeConversationId);

    // ── auth store（取 token 注入 agent）──
    const token = useAuthStore((s) => s.token);

    // ── 模型选择（ADR-011 §5）：推一次 /models 精简列表 + 记录选中 model_id（用于会话创建，覆盖 DEFAULT_MODEL）──
    const [modelOptions, setModelOptions] = useState<ModelSelectOption[]>([]);
    const [modelId, setModelId] = useState<string>('');

    // ── agent 选择：推一次 /agent/list 已启用列表 + 记录选中 agent_id（用于会话创建，绑定时注入）──
    const [agentOptions, setAgentOptions] = useState<AgentSelectOption[]>([]);
    const [agentId, setAgentId] = useState<string>('');

    // 挂载时拉一次 /models + /agent/list（不随会话切换重拉）
    useEffect(() => {
        const t = setTimeout(() => {
            void modelService.listOptions().then(setModelOptions);
            void agentService.listOptions().then(setAgentOptions);
        }, 0);
        return () => clearTimeout(t);
    }, []);

    // 挂载加载会话列表（内部默认选中首个并加载其历史消息）
    useEffect(() => {
        void loadConversations();
    }, [loadConversations]);

    // 草稿惰性创建成功 → 挂进列表 + 高亮（chatKey 不变 → 对话区不重挂载，保住首轮流式）
    const handleConversationCreated = useCallback(
        (conv: Conversation) => registerConversation(conv),
        [registerConversation],
    );

    // run 终态 → 拉该会话历史做权威刷新 + 同步会话列表 status（补充决策 4 / 状态同步）。
    // 正常完成（onRunFinished 仅为 success 终态触发）：权威刷新若后端尚未收口仍读到 running，
    // 前端以已知终态 completed 兜底回落，避免列表一直停在 running 转圈；后端更精确终态
    // （如 stopped / budget_exhausted）已在 refreshConversation 中保留，不覆盖。
    const handleRunFinished = useCallback(async () => {
        const id = useChatStore.getState().activeConversationId;
        if (!id) return;
        void refreshMessages(id);
        await refreshConversation(id);
        const cur = useChatStore.getState().conversations.find((c) => c.id === id);
        if (cur && cur.status === 'running') {
            useChatStore.getState().syncConversationStatus(id, 'completed');
        }
    }, [refreshMessages, refreshConversation]);

    // run 开始（RUN_STARTED）→ 同步会话列表 status（发起 / resume 后后端置 running）
    const handleRunStarted = useCallback(() => {
        const id = useChatStore.getState().activeConversationId;
        if (id) void refreshConversation(id);
    }, [refreshConversation]);

    // run 运行出错 → 同步会话列表 status（run_finished/error 事件）
    const handleError = useCallback(
        (error: Error) => {
            Toast.error(error.message);
            const id = useChatStore.getState().activeConversationId;
            if (id) void refreshConversation(id);
        },
        [refreshConversation],
    );

    // 会话切换时同步模型/agent 选择器：当前会话绑定了 model_id/agent_id（非空）→ 选择器选中该值；
    // 未绑定（null/空）→ 选择器清空（不保留上一次选中，避免让用户误以为当前会话已绑定 model/agent）。
    // 依赖 chatKey 判别「真实会话切换」：草稿态 chatKey 仍为 null（含惰性建会话后 registerConversation 置 activeConversationId 但 chatKey 不变），
    // 此时不重设选择值，避免改动重建 agent、切断草稿首轮流式链。
    // 依赖 activeConversationId 而非 conversations，切换会话才触发；防写死上一次选择的模型/agent。
    useEffect(() => {
        if (!chatKey) return;
        const cur = conversations.find((c) => c.id === activeConversationId);
        // 空串表示「未选」，createAgent 侧以 `'' || undefined` 转 undefined 走后端 is_default / 不绑定
        setModelId(cur?.model_id ?? '');
        setAgentId(cur?.agent_id ?? '');
    }, [chatKey, activeConversationId, conversations]);

    // 选模型联动：更新本地选中（重建 agent）+ 若当前是真实会话（非草稿）则调 conversation 更新接口持久化绑定的 model_id。
    const handleModelSelect = useCallback(
        (modelId: string) => {
            setModelId(modelId);
            const id = useChatStore.getState().activeConversationId;
            // 草稿态（无真实会话）不调更新接口，仅记录选择供惰性建会话注入
            if (id) {
                void updateConversationModelId(id, modelId).catch((e) =>
                    Toast.error(e instanceof Error ? e.message : '模型更新失败'),
                );
            }
        },
        [updateConversationModelId],
    );

    // 选 agent 联动：更新本地选中（影响惰性建会话的 agent 绑定）。后端 UpdateConversationRequest 不含 agent_id
    // （只读契约创建时绑定，ADR-032 决策 1），故不调更新接口，仅记录选择供新建会话注入；已绑定会话的 agent 在创建后不可改。
    const handleAgentSelect = useCallback((agent: string) => {
        setAgentId(agent);
    }, []);

    // agent 由 chatKey 驱动（null = 草稿态）；token 存在即构造（草稿态也能直接输入发首条消息）。
    // model/agent 选项：惰性建会话时用选中 modelId 覆盖 DEFAULT_MODEL（ADR-011 §5）、选中 agentId 绑定（ADR-032）；
    // modelId/agentId 变化重建 agent 使闭包捕获最新值，但 chatKey 不变 → 对话区不重挂载，保住草稿首轮流式。
    const agent = useMemo(
        () =>
            token
                ? chatService.createAgent(chatKey, token, {
                      onConversationCreated: handleConversationCreated,
                      model_id: modelId || undefined,
                      agent_id: agentId || undefined,
                  })
                : null,
        [token, chatKey, handleConversationCreated, modelId, agentId],
    );

    // 历史消息适配（刷新后引用变化 → syncedMessages 触发 hook 整体替换）
    const initialMessages = useMemo(() => adaptMessages(messages), [messages]);

    // ── 当前活跃会话的状态（驱动 AskUserCard disable + 输入框锁定，ADR-005 §3）──
    const activeConversation = useMemo(
        () => (chatKey ? conversations.find((c) => c.id === chatKey) : undefined),
        [conversations, chatKey],
    );
    // 草稿/新会话是虚拟会话：未选中任何真实会话时默认 active（初始状态，仅 running 才锁定，故草稿不锁可输入）
    const conversationStatus: ConversationStatus = activeConversation?.status ?? 'active';

    // ── 会话重命名 / 删除（hover 遮罩操作）──
    const [editVisible, setEditVisible] = useState(false);
    const [editingItem, setEditingItem] = useState<Conversation | null>(null);
    const [editTitle, setEditTitle] = useState('');

    const handleEditStart = useCallback((item: Conversation) => {
        setEditingItem(item);
        setEditTitle(item.title);
        setEditVisible(true);
    }, []);

    const handleEditSubmit = useCallback(async () => {
        if (!editingItem) return;
        const title = editTitle.trim();
        if (!title) {
            Toast.warning('名称不能为空');
            return;
        }
        try {
            await renameConversation(editingItem.id, title);
            Toast.success('已重命名');
            setEditVisible(false);
            setEditingItem(null);
        } catch (e) {
            Toast.error(e instanceof Error ? e.message : '重命名失败');
        }
    }, [editingItem, editTitle, renameConversation]);

    const handleDelete = useCallback(
        (item: Conversation) => {
            Modal.confirm({
                title: '删除会话',
                content: `确定删除「${item.title}」吗？删除后不可恢复。`,
                okType: 'danger',
                okText: '删除',
                cancelText: '取消',
                onOk: async () => {
                    try {
                        await deleteConversation(item.id);
                        Toast.success('已删除');
                    } catch (e) {
                        Toast.error(e instanceof Error ? e.message : '删除失败');
                    }
                },
            });
        },
        [deleteConversation],
    );

    const renderConversationItem = (item: Conversation) => {

        let className = styles.idleItem;

        let status: 'idle' | 'error' | 'warn' | 'running' | 'question' = 'idle'

        const statusMap = {
            error: <IconUploadError style={{ color: 'rgba(var(--semi-pink-3), 1)' }} />,
            warn: <IconMinusCircle style={{ color: 'rgba(var(--semi-amber-3), 1)' }} />,
            running: <IconSpin style={{ color: 'rgba(var(--semi-teal-3), 1)' }} spin />,
            question: <IconComment style={{ color: 'rgba(var(--semi-indigo-3), 1)' }} />,
        }

        // 状态判定（对齐后端 ConversationStatus 六态）：
        // active=初始状态、completed=正常完成 → 均归 idle（无进行中，不转圈）
        // running=agent 执行中 → running（旋转）
        if (item.status === 'running') {
            className = styles.runningItem;
            status = 'running';
        }
        // waiting：挂起等待外部决策（ask_user）→ question
        if (item.status === 'waiting') {
            className = styles.questionItem;
            status = 'question';
        }
        // budget_exhausted：预算耗尽（终态，不可继续）→ error
        if (['budget_exhausted', 'failed'].includes(item.status)) {
            className = styles.errorItem;
            status = 'error';
        }
        // stopped：协作式停止（终态）→ warn
        if (item.status === 'stopped') {
            className = styles.warnItem;
            status = 'warn';
        }
        // 选中状态
        if (item.id === activeConversationId) {
            className = className + ' ' + styles.activeItem;
        }

        return (
            <div className={styles.itemBox}>
                <List.Item
                    className={`${styles.conversationItem} ${className}`}
                    onClick={() => void selectConversation(item.id)}
                    extra={status !== 'idle' ? statusMap[status] : null}
                    main={
                        <div className={styles.itemBody}>
                            <div>
                                <Typography.Text strong>{item.title}</Typography.Text>
                                <br />
                                <Typography.Text type="tertiary" size="small">
                                    {/* 后端 updated_at 是 int64 时间戳（ms），snake_case 字段 */}
                                    {new Date(item.updated_at).toLocaleString()}
                                </Typography.Text>
                            </div>
                        </div>
                    }
                />
                {/* hover 遮罩：编辑 / 删除（stopPropagation 避免触发选中会话） */}
                <div className={styles.overlay}>
                    <Button
                        size="small"
                        icon={<IconEdit size="small" />}
                        theme='solid'
                        onClick={(e) => {
                            e.stopPropagation();
                            handleEditStart(item);
                        }}
                    />
                    <Divider layout='vertical' />
                    <Button
                        type="danger"
                        theme='solid'
                        size="small"
                        icon={<IconDelete size="small" />}
                        onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(item);
                        }}
                    />
                </div>
            </div>
        )
    }

    const [historyVisible, setHistoryVisible] = useState(true);

    const [filesVisible, setFilesVisible] = useState(false);
    

    return (
        <div className={styles.container}>
            {/* 顶部：标题 + 新增按钮 */}
            <div className={styles.header}>
                <Typography.Title heading={5}>
                    {activeConversation?.title ?? '新会话'}
                </Typography.Title>
                <Space>
                    <Button
                        size='small'
                        icon={<IconPlus size='small' />}
                        onClick={createConversation}
                    >
                        新会话
                    </Button>
                    <Divider layout='vertical' />
                    <Button
                        size='small'
                        theme={historyVisible ? "solid" : "light"}
                        icon={<IconHistory size='small' />}
                        onClick={() => {
                            setHistoryVisible(!historyVisible)
                            setFilesVisible(false)
                        }}
                    />
                    <Button
                        size='small'
                        theme={filesVisible ? "solid" : "light"}
                        icon={<IconFolderOpen size='small' />}
                        onClick={() => {
                            setFilesVisible(!filesVisible)
                            setHistoryVisible(false)
                        }}
                    />

                </Space>

            </div>
            {/* 左：对话 + 输入（FAiChat 一体承载，跨全高） */}
            <FCard className={historyVisible || filesVisible ? styles.chatArea : styles.chatAreaFull}>
                {agent && !loadingMessages ? (
                    // key 随会话切换/草稿稳定（null → 'draft'）→ 草稿首轮流式不重挂载
                    <FAiChat
                        key={chatKey ?? 'draft'}
                        agent={agent}
                        initialMessages={initialMessages}
                        syncedMessages={initialMessages}
                        onRunFinished={handleRunFinished}
                        onRunStarted={handleRunStarted}
                        placeholder="输入消息，Enter 发送"
                        conversationStatus={conversationStatus}
                        onError={handleError}
                        modelOptions={modelOptions}
                        selectedModelId={modelId}
                        onModelSelect={handleModelSelect}
                        agentOptions={agentOptions}
                        selectedAgentId={agentId}
                        onAgentSelect={handleAgentSelect}
                    />
                ) : (
                    <div className={styles.center}>
                        {loadingMessages ? <Spin /> : <NewConversationEmpty />}
                    </div>
                )}
            </FCard>

            {/* 右：会话历史（跨全高） */}
            {historyVisible && (
                <FCard className={styles.history} title="对话历史">
                    {loadingConversations ? (
                        <div className={styles.center}><Spin /></div>
                    ) : (
                        <List<Conversation>
                            dataSource={conversations}
                            renderItem={renderConversationItem}
                            emptyContent={<Empty description="暂无会话" />}
                        />
                    )}
                </FCard>
            )}

            {/* 右：产物（跨全高）——卡片样式复用对话区 ArtifactRenderer */}
            {filesVisible && (
                <FCard className={styles.history} title="产物列表">
                    {loadingConversations ? (
                        <div className={styles.center}><Spin /></div>
                    ) : (currentConversation?.artifacts?.length ? (
                        <List<Artifact>
                            dataSource={currentConversation.artifacts}
                            renderItem={(item, index) => <ArtifactCardItem artifact={item} index={index} />}
                            emptyContent={<Empty description="暂无产物" />}
                        />
                    ) : (
                        <Empty description="暂无产物" />
                    ))}
                </FCard>
            )}

            {/* 重命名会话 Modal */}
            <Modal
                title="重命名会话"
                visible={editVisible}
                onOk={handleEditSubmit}
                onCancel={() => setEditVisible(false)}
                okText="保存"
                cancelText="取消"
                maskClosable={false}
            >
                <Input
                    value={editTitle}
                    onChange={(v) => setEditTitle(v)}
                    placeholder="请输入会话名称"
                    onEnterPress={handleEditSubmit}
                />
            </Modal>
        </div>
    );
};



export default ChatPage;
