// 登录页：左右分栏（左品牌区 + 右登录卡片），整页统一流动色块动画背景 → Semi Form → useAuthStore.login → 跳回来源页。
// 已登录访问 /login 时反向守卫跳回 /（由路由表 LoginRoute 处理，见 router/routes.tsx）。
// 决策依据：ADR-004 §6、spec/auth.md。本次为视觉美化，交互行为不变。
// selfcheck:ignore-contract 纯视觉布局调整，行为契约不变
import React, { useState } from 'react';
import { Form, Button, Toast, Typography } from '@douyinfe/semi-ui';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '@/stores/auth';
import type { LoginRequest } from '@/schemas/auth';
import styles from './index.module.less';
import FullTextLogoSVG from '@/assets/svgs/black-full-text-logo.svg';
import RectLogoSVG from '@/assets/svgs/black-rect-logo.svg';

/** 品牌面板功能点标签（纯展示） */
const BRAND_FEATURES = ['Agent 智能体', 'Skill 技能', 'MCP 扩展工具', '多租户隔离'];

/** 底部霓虹音浪条：确定性伪随机（基于索引哈希），保证每次渲染稳定、不跳动。
 *  条数减至 18 → 单条宽度再次翻倍并铺满整屏；动画时长再次翻倍 → 滚动更慢；
 *  负延迟按顺序递增 → 波浪横向滚动，而非随机乱跳。 */
const EQ_BARS = Array.from({ length: 18 }, (_, i) => {
    const seed = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    const r = seed - Math.floor(seed);
    const duration = 5.6 + ((i * 37) % 41) / 100 * 8.8; // 5.6 ~ 14.4s（再慢一倍）
    return {
        baseHeight: 16 + r * 52, // 基础高度 16% ~ 68%
        duration,
        delay: -(i / 18) * 12, // 顺序错峰 → 横向滚动波浪
        color: i % 3,
    };
});

interface FromState {
  from?: string;
}

const LoginPage: React.FC = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const login = useAuthStore((s) => s.login);
    const [submitting, setSubmitting] = useState(false);

    // 来源路径由 RequireAuth 写入 location.state；缺省回首页
    const from = (location.state as FromState | null)?.from ?? '/';

    const handleSubmit = async (values: LoginRequest) => {
        setSubmitting(true);
        try {
            await login(values);
            navigate(from, { replace: true });
        } catch (err) {
            // 登录请求 401（凭证错误）不会触发 base.ts 的登出跳转循环（拦截器已判 /login 路径）
            Toast.error({
                content: err instanceof Error ? err.message : '登录失败',
                duration: 3,
            });
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className={styles.page}>
            {/* 整页统一背景层：流动色块 + 细腻颗粒（带动画，不参与交互） */}
            <div className={styles.background} aria-hidden>
                <div className={styles.mesh}>
                    <span className={`${styles.meshBlob} ${styles.blob1}`} />
                    <span className={`${styles.meshBlob} ${styles.blob2}`} />
                    <span className={`${styles.meshBlob} ${styles.blob3}`} />
                    <span className={`${styles.meshBlob} ${styles.blob4}`} />
                </div>
                {/* 底部霓虹音浪：像素矩形条、高度随机跳动 */}
                <div className={styles.eqLayer}>
                    {EQ_BARS.map((b, i) => (
                        <span
                            key={i}
                            className={`${styles.eqBar} ${styles[`eqBar${b.color}`]}`}
                            style={{
                                height: `${b.baseHeight}%`,
                                animationDuration: `${b.duration}s`,
                                animationDelay: `${b.delay}s`,
                            }}
                        />
                    ))}
                </div>
                <div className={styles.grain} />
            </div>

            {/* 左右分栏：左品牌区 + 右登录卡片（窄屏自动隐藏左栏） */}
            <div className={styles.layout}>
                {/* 左：品牌面板 */}
                <div className={styles.brand}>
                    <img src={FullTextLogoSVG} className={styles.brandLogo} alt="Fac-Ai" />
                    <div className={styles.brandBody}>
                        <Typography.Title heading={2} className={styles.brandTitle}>
                            AI 工作流 · 一站式管理台
                        </Typography.Title>
                        <Typography.Text className={styles.brandSubtitle}>
                            统一管理你的 Agent 智能体、Skill 技能与 MCP 扩展工具，与智能体对话，编排自动化工作流。
                        </Typography.Text>
                        <div className={styles.features}>
                            {BRAND_FEATURES.map((f) => (
                                <span key={f} className={styles.feature}>
                                    {f}
                                </span>
                            ))}
                        </div>
                    </div>
                    <div className={styles.brandFooter}>Fac-Ai Panel · AI 工作流管理平台</div>
                </div>

                {/* 右：表单区 */}
                <div className={styles.formSide}>
                    <div className={styles.formCard}>
                        <div className={styles.formHeader}>
                            <img src={RectLogoSVG} className={styles.formLogo} alt="Fac-Ai" />
                            <Typography.Title heading={3} className={styles.formTitle}>
                                登录 Fac-Ai 管理台
                            </Typography.Title>
                            <Typography.Text type="tertiary" className={styles.formSubtitle}>
                                欢迎回来，请输入账号密码开始使用
                            </Typography.Text>
                        </div>
                        <Form<LoginRequest> onSubmit={(v) => void handleSubmit(v)} labelPosition="inset">
                            <Form.Input
                                field="username"
                                label="用户名"
                                rules={[{ required: true, message: '请输入用户名' }]}
                                showClear
                            />
                            <Form.Input
                                field="password"
                                label="密码"
                                mode="password"
                                rules={[{ required: true, message: '请输入密码' }]}
                            />
                            <div style={{ textAlign: 'center', marginTop: 24 }}>
                                <Button htmlType="submit" theme="solid" loading={submitting} block>
                                    登录
                                </Button>
                            </div>
                        </Form>
                        <Typography.Text type="tertiary" size="small" className={styles.formFooter}>
                            账号由管理员分配，如遇问题请联系管理员
                        </Typography.Text>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default LoginPage;
