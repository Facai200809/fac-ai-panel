import React, { useState } from 'react';
import { Button, Divider, Pagination, Select, Space, Typography } from '@douyinfe/semi-ui';
import styles from './index.module.less'
import { IconGridView, IconListView, IconPlus } from '@douyinfe/semi-icons';

const McpPage: React.FC = () => {

    const [mode, setMode] = useState('grid');

    return <div className={styles.container}>
        <div className={styles.header} >
            <Typography.Title heading={5}>MCP-拓展工具</Typography.Title>
            <Space>
                <Button
                    size='small'
                    icon={<IconPlus size='small' />}
                >
                    新增
                </Button>
                <Divider layout='vertical' />
                <Select size='small' prefix={"租户筛选"} style={{ width: 300 }} />
                <Divider layout='vertical' />
                <Button
                    size='small'
                    icon={<IconListView size='small' />}
                    onClick={() => setMode('list')}
                    theme={mode === 'list' ? "solid" : 'borderless'}
                />
                <Button
                    size='small'
                    icon={<IconGridView size='small' />}
                    onClick={() => setMode('grid')}
                    theme={mode === 'grid' ? "solid" : 'borderless'}
                />
            </Space>

        </div>
        <div className={styles.content} />
    </div>;
};

export default McpPage;
