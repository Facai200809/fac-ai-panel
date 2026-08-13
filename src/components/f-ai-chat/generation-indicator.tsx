// generation-indicator.tsx
// generating 状态下的 loading 卡片，替代输入框。
// 样式参考 yd-ic-web-cli 的 GenerationIndicator：渐变边框 + 标题 + 滚动俏皮文案 + loading 动画。
// 卡片高度动态变化时，字号和动画尺寸用 CSS clamp + JS ResizeObserver 自适应。
import React, { useState, useEffect, useRef } from 'react';
import { Typography, Space } from '@douyinfe/semi-ui';
import LoaderDroplet from '@/components/loader-droplet';
import styles from './generation-indicator.module.less';

const FUN_THINKING_MESSAGES = [
  '正在火星考察课堂纪律...',
  '拉取月球分析报告中...',
  '正在编译知识星图...',
  '破解黑洞级难题中...',
  '正在连接 AI 超脑网络...',
  '量子计算分析进行中...',
  '星际教研数据同步中...',
  '正在校准全息投影仪...',
  '驯服野生教辅材料...',
  '给神经元递质泡咖啡...',
  '正在翻译远古板书...',
  '重组多维教学矩阵...',
  '调试校园时空裂缝...',
  '正在孵化知识晶体...',
  '给 AI 助教换电池...',
  '检索平行宇宙教案...',
  '正在蒸馏智慧因子...',
  '优化学习路径算法...',
  '消除知识熵增中...',
  '唤醒沉睡的教具...',
] as const;

const GenerationIndicator: React.FC = () => {
  const [thinkingMsgIndex, setThinkingMsgIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const [dropletSize, setDropletSize] = useState(48);

  useEffect(() => {
    const timer = setInterval(() => {
      setThinkingMsgIndex((i) => (i + 1) % FUN_THINKING_MESSAGES.length);
    }, 2500);
    return () => clearInterval(timer);
  }, []);

  // 根据卡片高度动态调整 LoaderDroplet 尺寸
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const h = el.clientHeight;
      // 高度 60px → 48，高度 300px → 120，线性插值并钳制
      const size = Math.round(Math.max(36, Math.min(120, 48 + (h - 60) * 0.3)));
      setDropletSize(size);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={containerRef} className={styles.thinkingCard}>
      <Space vertical align="start">
        <Typography.Title heading={6} className={styles.thinkingTitle}>
          助手正在全力为您工作...
        </Typography.Title>
        <Typography.Text type="tertiary" className={styles.thinkingSubtitle}>
          {FUN_THINKING_MESSAGES[thinkingMsgIndex]}
        </Typography.Text>
      </Space>
      <LoaderDroplet size={dropletSize} />
    </div>
  );
};

export default GenerationIndicator;
