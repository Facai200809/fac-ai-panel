// ArtifactRenderer 卡片点击测试：点击产物卡片触发 onArtifactClick 并携带该 artifact。
// mock Semi UI / 图标 / f-icon 组件，专注点击回调链路。
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('@douyinfe/semi-ui', () => {
  const Typography = {
    Title: (props: { children?: ReactNode }) => <h6>{props.children}</h6>,
    Text: (props: { children?: ReactNode }) => <span>{props.children}</span>,
  };
  const Space = (props: { children?: ReactNode; vertical?: boolean }) => (
    <div data-testid="semi-space" style={{ display: 'flex', flexDirection: props.vertical ? 'column' : 'row' }}>
      {props.children}
    </div>
  );
  return { Typography, Space };
});

vi.mock('@douyinfe/semi-icons', () => ({
  IconChevronRight: () => <span data-testid="chevron" />,
}));

vi.mock('@/components/f-icon', () => {
  const stubIcon = (name: string) =>
    function StubIcon() {
      return <span data-testid={name} />;
    };
  return {
    FCsvIcon: stubIcon('f-csv'),
    FExcelIcon: stubIcon('f-excel'),
    FHtmlIcon: stubIcon('f-html'),
    FJsonIcon: stubIcon('f-json'),
    FMdIcon: stubIcon('f-md'),
    FPdfIcon: stubIcon('f-pdf'),
    FPptIcon: stubIcon('f-ppt'),
    FTxtIcon: stubIcon('f-txt'),
    FWordIcon: stubIcon('f-word'),
  };
});

vi.mock('@/components/f-icon/FUnknownIcon', () => ({
  default: () => <span data-testid="f-unknown" />,
}));

import ArtifactRenderer from '@/components/f-ai-chat/renderers/artifact-renderer';

describe('ArtifactRenderer', () => {
  it('点击产物卡片应触发 onArtifactClick 并携带该 artifact', () => {
    const onClick = vi.fn();
    render(<ArtifactRenderer artifacts={[{ path: 'a.csv' }]} onArtifactClick={onClick} />);

    fireEvent.click(screen.getByText('a'));

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledWith({ path: 'a.csv' });
  });

  it('多卡片时点击各自触发对应 artifact（不串数据）', () => {
    const onClick = vi.fn();
    render(
      <ArtifactRenderer
        artifacts={[{ path: 'a.csv' }, { path: 'sub/b.docx' }]}
        onArtifactClick={onClick}
      />,
    );

    fireEvent.click(screen.getByText('b'));
    expect(onClick).toHaveBeenCalledWith({ path: 'sub/b.docx' });
    fireEvent.click(screen.getByText('a'));
    expect(onClick).toHaveBeenCalledWith({ path: 'a.csv' });
  });

  it('无 onArtifactClick 时点击卡片不报错', () => {
    render(<ArtifactRenderer artifacts={[{ path: 'a.csv' }]} />);
    expect(() => fireEvent.click(screen.getByText('a'))).not.toThrow();
  });

  it('artifacts 为空数组时应渲染 null', () => {
    const { container } = render(<ArtifactRenderer artifacts={[]} />);
    expect(container.firstChild).toBeNull();
  });
});
