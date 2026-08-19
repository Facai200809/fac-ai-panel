import React from 'react';
import { Button, Divider, Space, Tooltip, Typography } from '@douyinfe/semi-ui';
import { Outlet, useNavigate } from 'react-router-dom';
import { PAGE_ITEMS, OPERATION_ITEMS } from './menu';
import styles from './index.module.less';
import RectLogoSVG from '@/assets/svgs/black-rect-logo.svg';
import FullLogoSVG from '@/assets/svgs/white-full-logo.svg';

const LayoutPage: React.FC = () => {
    const navigate = useNavigate();

    return (
        <div className={styles.container}>
            <div className={styles.sider}>
                <Space vertical={true} spacing={24}>
                    <img src={RectLogoSVG} alt="logo" />
                    <Divider />
                    <Space vertical={true} spacing={16}>
                    {PAGE_ITEMS.map((item) => (
                        <Tooltip key={item.itemKey} content={item.text} position='right'>
                            <Button
                                theme='borderless'
                                icon={item.icon}
                                onClick={() => navigate(item.itemKey)}
                            />
                        </Tooltip>
                    ))}
                    </Space>
                </Space>

                <Space vertical={true}>
                    <Divider />
                    {OPERATION_ITEMS.map((item) => (
                        <Tooltip key={item.itemKey} content={item.text} position='right'>
                            <Button
                                theme='borderless'
                                icon={item.icon}
                                onClick={() => navigate(item.itemKey)}
                            />
                        </Tooltip>
                    ))}
                </Space>
            </div>
            {/* 右侧 */}
            <div className={styles.right}>
                <div className={styles.content}>
                    <Outlet />
                </div>
                <div className={styles.footer}>

                    <img src={FullLogoSVG} alt="logo" />
                    <Typography.Text >  ICP 黔备 xxxxxxxx </Typography.Text>
                    <Typography.Text > copyright @ 2026. Facai. </Typography.Text>

                </div>
            </div>
        </div>
    );
};

export default LayoutPage;
