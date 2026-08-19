// chat 页面：FAiChat 流式对话（左）+ 会话历史 List（右）。
// pages 负责：从 auth-store 取 token → 经 service 构造含鉴权的 ChatAgentSurface → 注入 FAiChat；
//            历史区用 Semi List 渲染会话切换；切换/刷新会话时从 store 读历史消息适配后以 syncedMessages 注入。
// 草稿态（ADR-006）：点「新建会话」零后端调用；首条消息时 agent 惰性建会话并回调 registerConversation。
// 决策依据：ADR-003、ADR-004 §7、ADR-006、spec/chat.md。
import React, { useEffect, useMemo, useCallback } from 'react';
import { List, Empty, Spin, Typography, Toast } from '@douyinfe/semi-ui';
import styles from './index.module.less';
import FCard from '@/components/f-card';
import FAiChat from '@/components/f-ai-chat';
import { chatService } from '@/services/chat';
import { useChatStore } from '@/stores/chat';
import { useAuthStore } from '@/stores/auth';
import type { Conversation, ConversationStatus } from '@/schemas/chat';
import { adaptMessages } from './adapt-messages';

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
    } = useChatStore();

    // ── auth store（取 token 注入 agent）──
    const token = useAuthStore((s) => s.token);

    // 挂载加载会话列表（内部默认选中首个并加载其历史消息）
    useEffect(() => {
        void loadConversations();
    }, [loadConversations]);

    // 草稿惰性创建成功 → 挂进列表 + 高亮（chatKey 不变 → 对话区不重挂载，保住首轮流式）
    const handleConversationCreated = useCallback(
        (conv: Conversation) => registerConversation(conv),
        [registerConversation],
    );

    // run 终态 → 拉该会话历史做权威刷新（补充决策 4）。
    // 目标会话取 store 实时值（getState 防闭包过期）：草稿首条消息创建会话后 activeConversationId 已指向新会话。
    const handleRunFinished = useCallback(() => {
        const id = useChatStore.getState().activeConversationId;
        if (id) void refreshMessages(id);
    }, [refreshMessages]);

    // agent 由 chatKey 驱动（null = 草稿态）；token 存在即构造（草稿态也能直接输入发首条消息）
    const agent = useMemo(
        () =>
            token
                ? chatService.createAgent(chatKey, token, { onConversationCreated: handleConversationCreated })
                : null,
        [token, chatKey, handleConversationCreated],
    );

    // 历史消息适配（刷新后引用变化 → syncedMessages 触发 hook 整体替换）
    const initialMessages = useMemo(() => adaptMessages(messages), [messages]);

    // ── 当前活跃会话的状态（驱动 AskUserCard disable + 输入框锁定，ADR-005 §3）──
    const activeConversation = useMemo(
        () => (chatKey ? conversations.find((c) => c.id === chatKey) : undefined),
        [conversations, chatKey],
    );
    const conversationStatus: ConversationStatus = activeConversation?.status ?? 'active';

    const renderConversationItem = (item: Conversation) => {

        let className = styles.idleItem;
        
        // budget_exhausted,failed,error 为错误状态
        if (item.status in ['budget_exhausted', 'failed', 'error']) {
            className = styles.errorItem;   
        } 
        // active,running,waiting 为运行状态
        if (item.status in ['active', 'running', 'waiting']) {
            className = styles.runningItem;
        } 
        // stopped 为警告状态
        if (item.status === 'stopped') {
            className = styles.warnItem;
        }
        // 选中状态
        if (item.id === activeConversationId) {
            className = styles.activeItem;
        }

        return (
            <List.Item
            className={`${styles.conversationItem} ${className}`}
            onClick={() => void selectConversation(item.id)}
            main={
                <div>
                    <Typography.Text strong>{item.title}</Typography.Text>
                    <br />
                    <Typography.Text type="tertiary" size="small">
                        {/* 后端 updated_at 是 int64 时间戳（ms），snake_case 字段 */}
                        {new Date(item.updated_at).toLocaleString()}
                    </Typography.Text>
                </div>
            }
        />
        )
    }

        


        

    return (
        <div className={styles.container}>
            {/* 左：对话 + 输入（FAiChat 一体承载，跨全高） */}
            <FCard className={styles.chatArea} title={activeConversation?.title ?? '新会话'}>
                {agent && !loadingMessages ? (
                    // key 随会话切换/草稿稳定（null → 'draft'）→ 草稿首轮流式不重挂载
                    <FAiChat
                        key={chatKey ?? 'draft'}
                        agent={agent}
                        initialMessages={initialMessages}
                        syncedMessages={initialMessages}
                        onRunFinished={handleRunFinished}
                        placeholder="输入消息，Enter 发送"
                        conversationStatus={conversationStatus}
                        onError={(error) => Toast.error(error.message)}
                    />
                ) : (
                    <div className={styles.center}>
                        {loadingMessages ? <Spin /> : <Empty description="开始对话" />}
                    </div>
                )}
            </FCard>

            {/* 右：会话历史（跨全高） */}
            <FCard className={styles.history} title="对话历史">
                {loadingConversations ? (
                    <div className={styles.center}><Spin /></div>
                ) : (
                    <List<Conversation>
                        dataSource={conversations}
                        renderItem={renderConversationItem}
                        header={
                            <a onClick={createConversation}>+ 新建会话</a>
                        }
                        emptyContent={<Empty description="暂无会话" />}
                    />
                )}
            </FCard>
        </div>
    );
};




export default ChatPage;
