// pages/layout/use-artifact-preview.ts
// 产物预览数据拉取 hook：store 状态（路径/会话/显隐）+ auth token → Blob + 三态。
// 归属 pages 层（可依赖 apis/media + stores）；f-artifact-preview 组件保持纯展示。
// 决策依据：ADR-012 决策 3/4。
import { useEffect, useState } from 'react';
import { useChatStore } from '@/stores/chat';
import { useAuthStore } from '@/stores/auth';
import { fetchArtifactBlob } from '@/apis/media';

interface ArtifactPreviewData {
  blob: Blob | null;
  /** 展示文件名（path 末段，供 jit-viewer 类型识别） */
  filename: string;
  loading: boolean;
  error: string | null;
}

/** 从 workspace 相对路径推导展示文件名（取末段，含后缀） */
function deriveFilename(path: string): string {
  return path.split('/').pop() ?? path;
}

function useArtifactPreview(): ArtifactPreviewData {
  const path = useChatStore((s) => s.selectedArtifactPath);
  const show = useChatStore((s) => s.showArtifactPreview);
  const conversationId = useChatStore((s) => s.activeConversationId);
  const token = useAuthStore((s) => s.token);

  const [data, setData] = useState<ArtifactPreviewData>({ blob: null, filename: '', loading: false, error: null });

  const ready = show && !!path && !!conversationId && !!token;

  useEffect(() => {
    if (!ready) {
      // 关闭 / 未选中 / 无会话 / 无 token → 复位（blob 置空，下次打开重拉）
      setData({ blob: null, filename: '', loading: false, error: null });
      return;
    }
    let cancelled = false;
    setData((d) => ({ ...d, loading: true, error: null }));
    const filename = deriveFilename(path!);
    void fetchArtifactBlob(conversationId!, path!, token!)
      .then((blob) => {
        if (cancelled) return;
        setData({ blob, filename, loading: false, error: null });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setData({ blob: null, filename, loading: false, error: e instanceof Error ? e.message : '产物加载失败' });
      });
    return () => {
      cancelled = true;
    };
  }, [ready, path, conversationId, token, show]);

  return data;
}

export default useArtifactPreview;
