// create-f-icon.tsx
// 将 `.svg?raw` 源文件包装为 Semi Icon 组件（对齐 FChatIcon 模式：IconProps 透传、svg 内部注入）。
// 适用于保留原始填充色的图标（如 file-types 多彩图标）：内部内容从源文件注入，
// 避免手工搬运超长 path 数据（转写易错），源文件保持唯一事实来源。
import React from 'react';
import Icon, { type IconProps } from '@douyinfe/semi-icons';

/** 通用 F 图标 props：继承 Semi IconProps 但剔除 svg（svg 由组件内部注入） */
export interface FIconProps extends Omit<IconProps, 'svg'> {}

/** 提取原始 svg 源串中 <svg ...> 与 </svg> 之间的内部内容（丢弃外层标签与 xml 声明） */
function extractSvgInner(rawSvg: string): string {
    const openEnd = rawSvg.indexOf('>', rawSvg.indexOf('<svg'));
    const closeStart = rawSvg.lastIndexOf('</svg>');
    return rawSvg.slice(openEnd + 1, closeStart);
}

/** 包装工厂：给定 svg 源串，返回一个可透传 IconProps 的 Icon 组件 */
export function createFIcon(rawSvg: string): React.FC<FIconProps> {
    const inner = extractSvgInner(rawSvg);
    const Comp: React.FC<FIconProps> = (props) => {
        const CustomIcon = () => (
            <svg
                viewBox="0 0 1024 1024"
                width="1em"
                height="1em"
                dangerouslySetInnerHTML={{ __html: inner }}
            />
        );
        return <Icon {...props} svg={<CustomIcon />} />;
    };
    return Comp;
}
