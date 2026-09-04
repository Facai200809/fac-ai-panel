import React from 'react';
import { Button, Divider, SideSheet, Space, Tooltip, Typography } from '@douyinfe/semi-ui';
import { Outlet, useNavigate } from 'react-router-dom';
import { PAGE_ITEMS, OPERATION_ITEMS } from './menu';
import type { MenuItem } from './menu';
import { useAuthStore } from '@/stores/auth';
import type { UserRole } from '@/schemas/user';
import styles from './index.module.less';
import RectLogoSVG from '@/assets/svgs/black-rect-logo.svg';
import FullLogoSVG from '@/assets/svgs/white-full-logo.svg';
import ArtifactPreview from '@/components/f-artifact-preview';
import { useChatStore } from '@/stores/chat';
import useArtifactPreview from './use-artifact-preview';

/** 按当前角色过滤菜单：roles 缺省 → 可视；限定 → 命中才可见（role 为 null 时限定项隐藏） */
function visibleItems(items: MenuItem[], role: string | null): MenuItem[] {
  return items.filter((it) => !it.roles || (role !== null && it.roles.includes(role as UserRole)));
}

const LayoutPage: React.FC = () => {

    const navigate = useNavigate();
    // 角色只从 auth store 的 user.role 读取，不解析 JWT（权限指南二）；随登录态变化驱动菜单重渲染
    const role = useAuthStore((s) => s.user?.role ?? null);
    const pageItems = visibleItems(PAGE_ITEMS, role);
    const operationItems = visibleItems(OPERATION_ITEMS, role);
    // 获取当前页面路径
    const currentPath = window.location.pathname;

    // ── 产物预览：全局 Layout 挂载 SideSheet（ADR-012 决策 2/3）──
    const showArtifactPreview = useChatStore((s) => s.showArtifactPreview);
    const closeArtifactPreview = useChatStore((s) => s.closeArtifactPreview);
    const { blob, filename, loading, error } = useArtifactPreview();

    return (
        <div className={styles.container}>
            <div className={styles.sider}>
                <Space vertical={true} spacing={24}>
                    <img src={RectLogoSVG} alt="logo" />
                    <Divider />
                    <Space vertical={true} spacing={16}>
                    {pageItems.map((item) => (
                        <Tooltip key={item.itemKey} content={item.text} position='right'>
                            <Button
                                key={item.itemKey}
                                theme={currentPath === item.itemKey ? 'solid' : 'borderless'}
                                icon={item.icon}
                                onClick={() => navigate(item.itemKey)}
                            />
                        </Tooltip>
                    ))}
                    </Space>
                </Space>
                <Space vertical={true}>
                    <Divider />
                    {operationItems.map((item) => (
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
            {/* 产物预览：全局 Layout 挂载，95% 宽从右侧滑出（ADR-012 决策 2/3） */}
            <SideSheet
                visible={showArtifactPreview}
                onCancel={closeArtifactPreview}
                placement="right"
                width="95%"
                maskClosable
                title={filename || '产物预览'}
            >
                <div style={{ height: 'calc(100vh - 120px)' }}>
                    <ArtifactPreview blob={blob} filename={filename} loading={loading} error={error} />
                </div>
            </SideSheet>
        </div>
    );
};

export default LayoutPage;
