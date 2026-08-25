// FMcpIcon.tsx —— 菜单图标 mcp（单色，currentColor + bold）
import React from 'react';
import Icon, { type IconProps } from '@douyinfe/semi-icons';

// 继承 IconProps 但剔除 svg（svg 由组件内部注入，不允许外部覆盖）
interface FMcpIconProps extends Omit<IconProps, 'svg'> {
    /** 加粗程度（0 = 原始不变），同 FChatIcon */
    bold?: number;
}

const FMcpIcon: React.FC<FMcpIconProps> = ({ bold = 0, ...restProps }) => {
    const CustomIcon = () => (
        <svg
            viewBox="0 0 1024 1024"
            width="1em" height="1em"
        >
            <path
                d="M768 192a64 64 0 0 0-64-64H416A352 352 0 0 0 64 480v64A352 352 0 0 0 416 896H704a64 64 0 0 0 64-64v-121.6h197.12V633.6H768V390.4h197.12V313.6H768V192z m-76.8 12.8v614.4H416l-13.312-0.32A275.2 275.2 0 0 1 140.8 544v-64l0.32-13.312A275.2 275.2 0 0 1 416 204.8h275.2z m-108.8 441.6V377.6H505.6v268.8h76.8z"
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

export default FMcpIcon;
