import type { EmptyProps } from "@douyinfe/semi-ui/lib/es/empty";
import Empty from "@douyinfe/semi-ui/lib/es/empty";
import TextFullLogo from '@/assets/svgs/black-full-text-logo.svg';

export const FEmpty: React.FC<EmptyProps> = (props) => {

    const boxStyle = {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100%',
        width: '100%',
    }

    return <div style={boxStyle}>
        <Empty
            image={props.image || TextFullLogo}
            imageStyle={{ width: '20vw', height: '10vh' }}
            {...props}
        />
    </div>
}