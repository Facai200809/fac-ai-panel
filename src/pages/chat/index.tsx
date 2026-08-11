// chat 页面：FAiChat 流式对话（左）+ 会话历史 List（右）。
// pages 负责：构造 AbstractAgent（经 service）注入 FAiChat、历史消息适配、会话切换渲染。
import React, { useEffect, useMemo } from 'react';
import { List, Empty, Spin, Typography } from '@douyinfe/semi-ui';
import styles from './index.module.less';
import FCard from '@/components/f-card';
import FAiChat from '@/components/f-ai-chat';
import type { FAiChatProps } from '@/components/f-ai-chat';
import { chatService } from '@/services/chat';
import { useChatStore } from '@/stores/chat';
import type { Conversation } from '@/schemas/chat';
import { adaptMessages } from './message-adapter';

const ChatPage: React.FC = () => {
    // ── store ──
    const {
        conversations,
        activeConversationId,
        messages,
        loadingConversations,
        loadingMessages,
        loadConversations,
        selectConversation,
        createConversation,
        removeConversation,
    } = useChatStore();

    // 挂载加载会话列表
    useEffect(() => {
        void loadConversations();
    }, [loadConversations]);

    // agent 随会话切换重建（service 构造 HttpAgent）
    const agent = useMemo(
        () => (activeConversationId ? chatService.createAgent(activeConversationId) : null),
        [activeConversationId],
    );

    // 历史消息适配为 FAiChat initialMessages
    const initialMessages = useMemo(() => adaptMessages(messages), [messages]);

    // 运行状态观测：cancelled 时通知后端释放资源
    const handleRunStateChange: FAiChatProps['onRunStateChange'] = (state) => {
        if (state === 'cancelled' && activeConversationId) {
            void chatService.stopGeneration(activeConversationId);
        }
    };

    return (
        <div className={styles.container}>
            {/* 左：对话 + 输入（FAiChat 一体承载，跨全高） */}
            <FCard className={styles.chatArea}>
                {loadingMessages ? (
                    <div className={styles.center}><Spin /></div>
                ) : agent ? (
                    // key 随会话切换 → 重挂载组件 + 新 agent + 新 initialMessages
                    <FAiChat
                        key={activeConversationId}
                        agent={agent}
                        initialMessages={initialMessages}
                        onRunStateChange={handleRunStateChange}
                        placeholder="输入消息，Enter 发送"
                    />
                ) : (
                    <div className={styles.center}>
                        <Empty description="选择或新建会话开始对话" />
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
                                            {new Date(item.updatedAt).toLocaleString()}
                                        </Typography.Text>
                                    </div>
                                }
                                extra={
                                    <a
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            void removeConversation(item.id);
                                        }}
                                    >
                                        删除
                                    </a>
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
