// 个人中心页：暖灰磨砂底 + 柔和渐变资料卡 + 玻璃拟态信息卡（对齐登录页视觉语言）。
// 用户信息来源 auth store，仅展示；退出登录调用 useAuthStore.logout() 清态后跳回 /login。
import React from 'react';
import { Avatar, Button, Space, Tag, Toast, Typography } from '@douyinfe/semi-ui';
import { IconExit } from '@douyinfe/semi-icons';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/auth';
import type { User } from '@/schemas/auth';
import styles from './index.module.less';

/** 根据用户字段取昵称（display_name 优先，兜底 username） */
function displayName(user: User): string {
  return user.display_name?.trim() || user.username;
}

/** 秒时间戳 → 本地字符串；无效值留空 */
function fmtTime(ts?: number): string {
  if (!ts) return '-';
  const d = new Date(ts * 1000);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString();
}

/** 空值兜底展示 */
const orDash = (value: string | null | undefined) => (value?.trim() ? value : '-');

/** 角色 → 展示用 Tag 颜色（未知角色灰） */
function roleColor(role: string): 'red' | 'blue' | 'green' | 'grey' {
  if (role === 'super_admin') return 'red';
  if (role === 'tenant_admin') return 'blue';
  return 'green';
}

const STATUS_TEXT: Record<string, string> = { active: '正常', disabled: '停用' };

const MinePage: React.FC = () => {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  const handleLogout = () => {
    logout(); // 清 localStorage + 重置 state
    Toast.success('已退出登录');
    navigate('/login', { replace: true });
  };

  if (!user) {
    return null; // 未登录不会进入此页（RequireAuth 守卫），兜底空白
  }

  const metaItems: Array<{ key: string; value: string }> = [
    { key: '用户 ID', value: orDash(user.id) },
    { key: '租户 ID', value: orDash(user.tenant_id) },
    { key: '邮箱', value: orDash(user.email) },
    { key: '手机', value: orDash(user.phone) },
    { key: '创建时间', value: fmtTime(user.created_at) },
    { key: '更新时间', value: fmtTime(user.updated_at) },
  ];

  return (
    <div className={styles.page}>
      {/* 柔和流动色块背景（同登录页 mesh，装饰不交互） */}
      <div className={styles.background} aria-hidden>
        <span className={`${styles.blob} ${styles.blob1}`} />
        <span className={`${styles.blob} ${styles.blob2}`} />
        <span className={`${styles.blob} ${styles.blob3}`} />
      </div>

      <div className={styles.content}>
        {/* 顶部标题 */}
        <div className={styles.header}>
          <Typography.Title heading={4}>个人中心</Typography.Title>
          <Typography.Text type="tertiary">管理你的账号信息与登录状态</Typography.Text>
        </div>

        {/* 渐变资料卡：头像 + 昵称 + 角色/状态 */}
        <div className={styles.hero}>
          <div className={styles.heroGlow} aria-hidden />
          <Avatar size="extra-large" className={styles.avatar}>
            {displayName(user).slice(0, 1).toUpperCase()}
          </Avatar>
          <div className={styles.heroBody}>
            <div className={styles.heroNameRow}>
              <Typography.Title heading={3} className={styles.heroName}>
                {displayName(user)}
              </Typography.Title>
              <Tag color={roleColor(user.role)} className={styles.roleTag}>{user.role || 'member'}</Tag>
              <Tag color={user.status === 'active' ? 'green' : 'grey'}>{STATUS_TEXT[user.status] ?? user.status ?? '-'}</Tag>
            </div>
            <Typography.Text className={styles.heroSub}>@{user.username}</Typography.Text>
          </div>
        </div>

        {/* 信息卡：关键字段（玻璃拟态） */}
        <div className={styles.sheet}>
          <div className={styles.sheetTitle}>账号信息</div>
          <div className={styles.metaGrid}>
            {metaItems.map((item) => (
              <div key={item.key} className={styles.metaItem}>
                <div className={styles.metaKey}>{item.key}</div>
                <div className={styles.metaValue} title={item.value}>{item.value}</div>
              </div>
            ))}
          </div>
        </div>

        {/* 退出登录 */}
        <div className={styles.logout}>
          <Typography.Text type="tertiary">
            退出后将清除本地登录凭证，需要重新登录方可继续使用。
          </Typography.Text>
          <Space>
            <Button type="danger" theme="solid" icon={<IconExit />} onClick={handleLogout}>
              退出登录
            </Button>
          </Space>
        </div>
      </div>
    </div>
  );
};

export default MinePage;