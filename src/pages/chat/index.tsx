import React from 'react';
import styles from './index.module.less';
import FCard from '@/components/f-card';



const ChatPage: React.FC = () => {
    return <div className={styles.container}>
        <FCard>
            <div className={styles.body}>
                Chat-对话
            </div>
        </FCard>
        <FCard className={styles.history}>
            Agent-智能体
        </FCard>
    </div>;
};

export default ChatPage;
