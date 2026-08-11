import { Card } from '@douyinfe/semi-ui';
import type { CardProps } from '@douyinfe/semi-ui/lib/es/card';

// FC 组件 props 类型别名，后续可在此扩展自有属性
type FCardProps = CardProps;


const FCard: React.FC<FCardProps> = (props) => {

    const hasHeader = props.title || props.header || props.headerExtraContent;
    const hasFooter = props.footer || props.actions;
    const isFull = !hasHeader && !hasFooter;
    const isMini = hasHeader && hasFooter;
    const bodyStyle = (): React.CSSProperties => {
        const common: React.CSSProperties = { padding: 'var(--spacing-base)', overflowX: 'hidden', overflowY: 'auto' };
        if (isFull) return { height: '100%', ...common };
        if (isMini) return { height: 'calc(100% - 60px)', ...common };
        if (hasHeader) return { height: 'calc(100% - 2 * var(--spacing-base) - 23px)', ...common };
        if (hasFooter) return { height: 'calc(100% - 20px)', ...common };
        return common;
    }


    return <Card
        {...props}
        bordered={false}
        shadows="always"
        bodyStyle={bodyStyle()}
        headerStyle={{ padding: 'var(--spacing-base)' }}
    />
};

export default FCard;
