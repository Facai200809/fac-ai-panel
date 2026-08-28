// FLlmManageIcon.tsx —— 菜单图标 llm-manage（单色，currentColor + bold）
import React from 'react';
import Icon, { type IconProps } from '@douyinfe/semi-icons';

// 继承 IconProps 但剔除 svg（svg 由组件内部注入，不允许外部覆盖）
interface FLlmManageIconProps extends Omit<IconProps, 'svg'> {
    /** 加粗程度（0 = 原始不变），同 FChatIcon */
    bold?: number;
}

const FLlmManageIcon: React.FC<FLlmManageIconProps> = ({ bold = 0, ...restProps }) => {
    const CustomIcon = () => (
        <svg viewBox="0 0 1024 1024"
            width="1em" height="1em"
        >
            <path
                d="M794.86 564.3V342.14l-278.63 151.9v328.37l27.87-13.93v62.41l-43.3 21.62-12.43 6.13-362.22-181.1V293.1L488.37 112l362.22 181.09v271.2h-55.73zM181.87 683.15l278.63 139.3V493.97l-278.63-151.9v341.07z m306.5-508.91L228.91 304.18 488.37 445.6v0.11l259.46-141.53-259.46-129.94zM842.12 912V633.39h55.73V912h-55.73z m-111.45-55.95l-55.72 0.12V912h-55.72V716.98c0-45.86 37.78-83.58 83.59-83.58s83.59 37.73 83.59 83.58V912h-55.72v-55.95z m0-139.07c0-15.71-12.21-27.86-27.86-27.86s-27.86 12.15-27.86 27.86v83.47l55.72-0.11v-83.36z"
                fill="currentColor"
                stroke="currentColor"
                strokeWidth={bold > 0 ? bold * 2 : 0}
                strokeLinejoin="round"
                paintOrder="stroke fill"
                vectorEffect="non-scaling-stroke"
            />
        </svg>
    );

    return <Icon {...restProps} svg={<CustomIcon />} />;
};

export default FLlmManageIcon;
