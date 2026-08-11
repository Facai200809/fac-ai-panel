// domain ChatMessage[]（持久化历史）→ Semi Message[]（FAiChat initialMessages）。
// 只做形状适配，不耦合业务逻辑——schemas 不引入 Semi 类型，适配归 pages。
import type { ChatMessage } from '@/schemas/chat';
// Semi Message 类型从 lib/es 深路径导入（包 exports 已声明，类型稳定）
import type { Message as SemiMessage } from '@douyinfe/semi-ui/lib/es/aiChatDialogue';

/**
 * 把 domain ChatMessage[] 适配为 Semi Message[]（FAiChat initialMessages）。
 * 历史消息均为终态（completed / failed / cancelled），status 直接透传。
 */
function adaptMessages(messages: ChatMessage[]): SemiMessage[] {
  return messages.map((m) => ({
    id: m.id,
    role: m.role,
    // ChatMessage.content 为纯文本，Semi Message.content 接受 string
    content: m.content,
    status: m.status,
  }));
}

export { adaptMessages };
