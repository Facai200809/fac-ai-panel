import React from 'react';
import { Layout, Nav } from '@douyinfe/semi-ui';
import { IconSetting, IconUser } from '@douyinfe/semi-icons';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { MENU_ITEMS } from './menu';
import styles from './index.module.less';
import FCard from '@/components/f-card';


const { Sider, Header, Content } = Layout;

const LayoutPage: React.FC = () => {
    const location = useLocation();
    const navigate = useNavigate();

    return (
        <Layout className={styles.layout}>
            <Sider>
                <Nav
                    bodyStyle={{ height: '100%' }}
                    items={MENU_ITEMS}
                    selectedKeys={[location.pathname]}
                    onSelect={({ itemKey }) => navigate(String(itemKey))}
                    header={{ text: 'fac-ai-panel' }}
                    footer={{ children: <IconSetting size="large" /> }}
                />
            </Sider>
            <Layout>
                <Header className={styles.header}>
                    <IconUser size="large" />
                    
                </Header>
                <Content className={styles.content}>
                    <FCard title="Card Title">
                    </FCard>
                    <Outlet />
                </Content>
            </Layout>
        </Layout>
    );
};

export default LayoutPage;
