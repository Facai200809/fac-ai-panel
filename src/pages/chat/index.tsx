import React from 'react';
import styles from './index.module.less';
import FCard from '@/components/f-card';


const ChatPage: React.FC = () => {
    return <div className={styles.container}>
        <FCard title="当前对话的 title">
            <div className={styles.body}>
                这里放对话消息
            </div>
        </FCard>
        <FCard className={styles.history} title="对话历史-history">
            <div className={styles.body}>
                这里放历史记录
            </div>
        </FCard>
        <FCard>
            <div className={styles.body} >
                这里放输入框
            </div>
        </FCard>
    </div>;
};

export default ChatPage;
