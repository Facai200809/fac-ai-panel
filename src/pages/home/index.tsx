// 临时首页 —— 仅用于验证 layout 可运行，后续会清除
import { Card, Typography } from '@douyinfe/semi-ui';

const { Title, Paragraph } = Typography;

const Home = () => {
  return (
    <Card title="首页" bordered={false}>
      <Title heading={3}>fac-ai-panel 社区</Title>
      <Paragraph>
        SaaS 智能体工厂配套前端面板。这是一个临时页面，用于验证 Layout + 路由 + Semi-UI 主题是否正常工作。
      </Paragraph>
    </Card>
  );
};

export default Home;
