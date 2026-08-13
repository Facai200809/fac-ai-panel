// chat 页面：FAiChat 流式对话（左）+ 会话历史 List（右）。
// pages 负责：从 auth-store 取 token → 经 service 构造含鉴权的 AbstractAgent → 注入 FAiChat；
//            历史区用 Semi List 渲染会话切换；切换会话时从 store 读历史消息适配后注入 initialMessages。
// 决策依据：ADR-003、ADR-004 §7、spec/chat.md。
import React, { useEffect, useMemo } from 'react';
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
        loadingConversations,
        messages,
        loadingMessages,
        loadConversations,
        selectConversation,
        createConversation,
    } = useChatStore();

    // ── auth store（取 token 注入 agent）──
    const token = useAuthStore((s) => s.token);

    // 挂载加载会话列表（内部默认选中首个并加载其历史消息）
    useEffect(() => {
        void loadConversations();
    }, [loadConversations]);

    // agent 随会话切换重建（含鉴权 token；token 缺失时不构造，守卫保证进入页面前已登录）
    const agent = useMemo(
        () =>
            activeConversationId && token
                ? chatService.createAgent(activeConversationId, token)
                : null,
        [activeConversationId, token],
    );

    // 历史消息适配（loadingMessages 期间 FAiChat 不渲染，数据就绪后同步给到 initialMessages）
    const initialMessages = useMemo(() => adaptMessages(messages), [messages]);

    // ── 当前活跃会话的状态（驱动 AskUserCard disable + 输入框锁定，ADR-005 §3）──
    const activeConversation = useMemo(
        () => conversations.find((c) => c.id === activeConversationId),
        [conversations, activeConversationId],
    );
    const conversationStatus: ConversationStatus = activeConversation?.status ?? 'active';

    return (
        <div className={styles.container}>
            {/* 左：对话 + 输入（FAiChat 一体承载，跨全高） */}
            <FCard className={styles.chatArea} title={activeConversation?.title ?? '新会话'}>
                {agent && !loadingMessages ? (
                    // key 随会话切换 → 重挂载组件 + 新 agent + 已加载的历史消息
                    <FAiChat
                        key={activeConversationId}
                        agent={agent}
                        initialMessages={initialMessages}
                        placeholder="输入消息，Enter 发送"
                        conversationStatus={conversationStatus}
                        onError={(error) => Toast.error(error.message)}
                    />
                ) : (
                    <div className={styles.center}>
                        {loadingMessages ? <Spin /> : <Empty description="选择或新建会话开始对话" />}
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
                        renderItem={(item) => (
                            <List.Item
                                className={item.id === activeConversationId ? styles.activeItem : undefined}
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
                        )}
                        header={
                            <a onClick={() => void createConversation()}>+ 新建会话</a>
                        }
                        emptyContent={<Empty description="暂无会话" />}
                    />
                )}
            </FCard>
        </div>
    );
};

export default ChatPage;
