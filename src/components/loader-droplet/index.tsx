import type { ReactElement } from 'react';
import { useId } from 'react';
import styles from './index.module.less';

/**
 * LoaderDroplet 组件属性
 */
interface LoaderDropletProps {
  /** 动画尺寸（直径 px），默认 100 */
  size?: number;
  /** 额外的 CSS 类名 */
  className?: string;
}

/**
 * 水滴融合加载动画组件
 * 使用 SVG mask + blur/contrast 实现 gooey 液体融合效果，
 * 通过 CSS scale 实现等比缩放
 * @param props - 组件属性
 * @returns 加载动画 React 元素
 */
const LoaderDroplet = ({ size = 100, className }: LoaderDropletProps): ReactElement => {
  const maskId = useId();
  const rootClass = [styles.loader, className].filter(Boolean).join(' ');
  const scale = size / 100;

  return (
    <div
      className={rootClass}
      style={{ '--size': scale } as React.CSSProperties}
    >
      <svg width={100} height={100} viewBox="0 0 100 100" className={styles.svg}>
        <defs>
          <mask id={maskId} className={styles.clipping}>
            <polygon className={styles['clipping__polygon']} points="0,0 100,0 100,100 0,100" fill="black" />
            <polygon className={styles['clipping__polygon']} points="25,25 75,25 50,75" fill="white" />
            <polygon className={styles['clipping__polygon']} points="50,25 75,75 25,75" fill="white" />
            <polygon className={styles['clipping__polygon']} points="35,35 65,35 50,65" fill="white" />
            <polygon className={styles['clipping__polygon']} points="35,35 65,35 50,65" fill="white" />
            <polygon className={styles['clipping__polygon']} points="35,35 65,35 50,65" fill="white" />
            <polygon className={styles['clipping__polygon']} points="35,35 65,35 50,65" fill="white" />
          </mask>
        </defs>
      </svg>
      <div
        className={styles.box}
        style={{ mask: `url(#${maskId})`, WebkitMask: `url(#${maskId})` }}
      />
    </div>
  );
};

export default LoaderDroplet;
