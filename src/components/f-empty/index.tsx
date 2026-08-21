import type { EmptyProps } from "@douyinfe/semi-ui/lib/es/empty";
import Empty from "@douyinfe/semi-ui/lib/es/empty";
import TextFullLogo from '@/assets/svgs/black-full-text-logo.svg';
import { Divider, Space, Typography } from "@douyinfe/semi-ui";

export interface FEmptyProps extends EmptyProps {

}

export const FEmpty: React.FC<FEmptyProps> = (props) => {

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

const colors = [
    'amber', 'blue', 'cyan', 'green',
    'grey', 'indigo', 'light-blue', 'light-green',
    'lime', 'orange', 'pink', 'purple',
    'red', 'teal', 'violet', 'yellow'
]


export const NewConversationEmpty = () => {


    const agentGrid = () => {

        const gridStyle = {
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gridTemplateRows: 'repeat(3, 1fr)',
            gap: 16,
            width: '60vw',
            maxWidth: 1000,
            cursor: 'pointer',
        }

        const fakeAgents = Array.from({ length: 9 }, (_, i) => ({
            id: i,
            name: `Agent ${i}`,
            description: `这是一个智能体，用于 ${i}`,
        }))


        const renderAgentCard = (agent: typeof fakeAgents[0], index: number) => {

            const color = colors[index % colors.length]

            const agentCardStyle: React.CSSProperties = {
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                justifyContent: 'flex-start',
                backgroundColor: `rgba(var(--semi-${color}-0), 1)`,
                borderLeft: `4px solid rgba(var(--semi-${color}-3), 1)`,
                gap: 8,
                padding: '8px 16px',
                borderRadius: 12,
            }

            return <div style={agentCardStyle}>
                <Typography.Text style={{ color: `rgba(var(--semi-${color}-4), 1)` }} strong >{agent.name}</Typography.Text>
                <Typography.Text style={{ color: `rgba(var(--semi-${color}-4), 1)` }} >{agent.description}</Typography.Text>
            </div>
        }

        return (
            <div style={gridStyle}>
                {fakeAgents.map((agent, index) => renderAgentCard(agent, index))}
            </div>
        )
    }

    return <FEmpty
        title="选择一个 Agent 开始新的会话!"
        description={agentGrid()}
        children={<Space spacing={'loose'} style={{ width: '100%', justifyContent: 'center' }}>
            <Typography.Text link underline>换一批</Typography.Text>
            <Divider layout="vertical" />
            <Typography.Text link underline>Agent - 智能体</Typography.Text>
            <Divider layout="vertical" />
            <Typography.Text link underline>Skill - 技能</Typography.Text>
            <Divider layout="vertical" />
            <Typography.Text link underline>Mcp - 拓展工具</Typography.Text>
        </Space>} />;
};