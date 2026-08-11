// 登录页：Semi Form（用户名 + 密码）→ useAuthStore.login → 跳回来源页。
// 已登录访问 /login 时反向守卫跳回 /（由路由表 LoginRoute 处理，见 router/routes.tsx）。
// 决策依据：ADR-004 §6、spec/auth.md。
import React, { useState } from 'react';
import { Form, Button, Toast, Typography } from '@douyinfe/semi-ui';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '@/stores/auth';
import type { LoginRequest } from '@/schemas/auth';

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
        <div style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            height: '100vh',
        }}>
            <div style={{ width: 320 }}>
                <Typography.Title heading={3} style={{ textAlign: 'center', marginBottom: 24 }}>
                    登录
                </Typography.Title>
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
                    <div style={{ textAlign: 'center', marginTop: 16 }}>
                        <Button htmlType="submit" theme="solid" loading={submitting} block>
                            登录
                        </Button>
                    </div>
                </Form>
            </div>
        </div>
    );
};

export default LoginPage;
