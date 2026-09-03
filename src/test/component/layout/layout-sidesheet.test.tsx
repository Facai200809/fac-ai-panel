// Layout SideSheet 产物预览测试：聚焦 store 显隐状态与 SideSheet 的联动。
// mock use-artifact-preview（返回固定数据）+ mock ArtifactPreview（避免 jit-viewer 依赖）。
// 桩 Semi UI / Semi Icons 避免真实包引入 lottie-web（jsdom 无 canvas）导致崩溃，
// 用真实 chat store 控制显隐，验证 SideSheet 打开 / 关闭（点遮罩 → onCancel → closeArtifactPreview）。
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import LayoutPage from '@/pages/layout';
import { useChatStore } from '@/stores/chat';

// mock 预览数据 hook：返回固定就绪数据（不触发真实 fetch / store 订阅）
vi.mock('@/pages/layout/use-artifact-preview', () => ({
  default: () => ({ blob: new Blob(), filename: 'a.csv', loading: false, error: null }),
}));

// mock 预览组件：避免引入 jit-viewer 真实渲染，专注 SideSheet 显隐
vi.mock('@/components/f-artifact-preview', () => ({
  default: () => <div data-testid="mock-artifact-preview" />,
}));

// 桩 Semi UI：SideSheet 模拟「visible 时渲染内容 + 可点击遮罩触发 onCancel」
vi.mock('@douyinfe/semi-ui', () => {
  const SideSheet = (props: {
    visible?: boolean;
    onCancel?: () => void;
    title?: ReactNode;
    children?: ReactNode;
  }) =>
    props.visible ? (
      <div data-testid="sidesheet">
        <div className="semi-sidesheet-mask" onClick={props.onCancel} />
        <div data-testid="sidesheet-content">
          {props.title}
          {props.children}
        </div>
      </div>
    ) : null;
  const Button = (props: { children?: ReactNode }) => <button type="button">{props.children}</button>;
  const Divider = () => null;
  const Space = (props: { children?: ReactNode }) => <div>{props.children}</div>;
  const Tooltip = (props: { children?: ReactNode }) => <div>{props.children}</div>;
  const Typography = { Text: (props: { children?: ReactNode }) => <span>{props.children}</span> };
  return { SideSheet, Button, Divider, Space, Tooltip, Typography };
});

// 桩 Semi Icons：menu 与自定义 f-icon 仅需占位组件，避免真实包副作用
vi.mock('@douyinfe/semi-icons', () => {
  const Icon = (props: { children?: ReactNode }) => <span>{props.children}</span>;
  const Named = () => <span />;
  return {
    default: Icon,
    IconFlowChartStroked: Named,
    IconUserListStroked: Named,
    IconSettingStroked: Named,
    IconUserStroked: Named,
  };
});

describe('Layout SideSheet 产物预览', () => {
  beforeEach(() => {
    useChatStore.setState({ showArtifactPreview: false, selectedArtifactPath: null });
  });

  const renderLayout = () =>
    render(
      <MemoryRouter>
        <LayoutPage />
      </MemoryRouter>,
    );

  it('showArtifactPreview=true 时 SideSheet 打开并渲染预览内容', () => {
    useChatStore.setState({ showArtifactPreview: true, selectedArtifactPath: 'a.csv' });
    renderLayout();
    expect(screen.getByTestId('mock-artifact-preview')).toBeDefined();
  });

  it('showArtifactPreview=false 时不渲染预览内容', () => {
    renderLayout();
    expect(screen.queryByTestId('mock-artifact-preview')).toBeNull();
  });

  it('点遮罩关闭后 store.showArtifactPreview 应为 false', () => {
    useChatStore.setState({ showArtifactPreview: true, selectedArtifactPath: 'a.csv' });
    renderLayout();
    const mask = document.querySelector('.semi-sidesheet-mask');
    expect(mask).not.toBeNull();
    fireEvent.click(mask!);
    expect(useChatStore.getState().showArtifactPreview).toBe(false);
  });
});
