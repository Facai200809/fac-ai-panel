import React, { useState } from 'react';
import { Button, Divider, Space, Typography } from '@douyinfe/semi-ui';
import styles from './index.module.less'
import FullLogo from '@/assets/svgs/black-full-text-logo.svg';
import { IconGridView, IconListView } from '@douyinfe/semi-icons';

const McpPage: React.FC = () => {

    const [mode, setMode] = useState('grid');

    return <div className={styles.container}>
        <div className={styles.header} >
            <Space>
                <Typography.Title heading={5}>MCP-拓展工具</Typography.Title>
                <Divider layout='vertical' />
                <Button
                    size='small'
                    icon={<IconGridView size='small' />}
                    onClick={() => setMode('grid')}
                    theme={mode === 'grid' ? "solid" : 'borderless'}
                />
                <Button
                    size='small'
                    icon={<IconListView size='small' />}
                    onClick={() => setMode('list')}
                    theme={mode === 'list' ? "solid" : 'borderless'}
                />
            </Space>

            <img src={FullLogo} alt="LOGO" />
        </div>
        <div className={styles.sider} />
        <div className={styles.content} />
    </div>;
};

export default McpPage;
