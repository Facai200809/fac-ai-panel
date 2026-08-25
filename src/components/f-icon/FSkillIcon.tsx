// FSkillIcon.tsx —— 菜单图标 skill（单色，currentColor + bold）
import React from 'react';
import Icon, { type IconProps } from '@douyinfe/semi-icons';

// 继承 IconProps 但剔除 svg（svg 由组件内部注入，不允许外部覆盖）
interface FSkillIconProps extends Omit<IconProps, 'svg'> {
    /** 加粗程度（0 = 原始不变），同 FChatIcon */
    bold?: number;
}

const FSkillIcon: React.FC<FSkillIconProps> = ({ bold = 0, ...restProps }) => {
    const CustomIcon = () => (
        <svg
            viewBox="0 0 1024 1024"
            width="1em" height="1em"
        >
            <path
                d="M665.6 934.4a38.4 38.4 0 0 1 5.222 76.442l-5.222 0.358H358.4a38.4 38.4 0 0 1-5.222-76.442l5.222-0.358h307.2zM512 12.8a422.4 422.4 0 0 1 195.38 796.98l-3.38 1.689V870.4a38.4 38.4 0 0 1-33.178 38.042l-5.222 0.358H358.4a38.4 38.4 0 0 1-38.4-38.4v-58.931l-3.328-1.639A422.4 422.4 0 0 1 89.856 450.1l-0.256-14.9A422.4 422.4 0 0 1 512 12.8z m0 76.8a345.6 345.6 0 0 0-138.24 662.477 38.438 38.438 0 0 1 23.04 35.225L396.749 832l79.053 0.051a38.144 38.144 0 0 1-1.844-7.68l-0.358-5.171V570.317L340.02 436.736a38.4 38.4 0 0 1 50.38-57.702l3.942 3.43L512 500.122l117.658-117.658a38.4 38.4 0 0 1 50.38-3.43l3.943 3.43a38.4 38.4 0 0 1 3.43 50.38l-3.43 3.892L550.4 570.266V819.2a38.349 38.349 0 0 1-2.202 12.851L627.2 832v-44.749c0-13.363 6.963-25.6 18.022-32.563l5.018-2.611A345.651 345.651 0 0 0 512 89.6z"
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

export default FSkillIcon;
