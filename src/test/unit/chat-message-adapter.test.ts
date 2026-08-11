// adaptMessages 纯函数测试：验证 domain ChatMessage[] → Semi Message[] 字段映射。
import { describe, it, expect } from 'vitest';
import { adaptMessages } from '@/pages/chat/message-adapter';
import type { ChatMessage } from '@/schemas/chat';

describe('adaptMessages', () => {
  it('应把 ChatMessage[] 映射为 Semi Message[]，保留 id/role/content/status', () => {
    const source: ChatMessage[] = [
      {
        id: 'm1',
        role: 'user',
        content: '你好',
        status: 'completed',
        createdAt: '2026-08-11T00:00:00.000Z',
      },
      {
        id: 'm2',
        role: 'assistant',
        content: '我是 AI 助手',
        status: 'completed',
        createdAt: '2026-08-11T00:00:01.000Z',
        model: 'gpt-4',
      },
    ];

    const result = adaptMessages(source);

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      id: 'm1',
      role: 'user',
      content: '你好',
      status: 'completed',
    });
    expect(result[1]).toEqual({
      id: 'm2',
      role: 'assistant',
      content: '我是 AI 助手',
      status: 'completed',
    });
  });

  it('空数组应返回空数组', () => {
    expect(adaptMessages([])).toEqual([]);
  });

  it('应保留 failed / cancelled 等终态 status 透传', () => {
    const source: ChatMessage[] = [
      { id: 'f1', role: 'assistant', content: '出错了', status: 'failed', createdAt: '2026-08-11T00:00:00.000Z' },
      { id: 'c1', role: 'assistant', content: '已中断', status: 'cancelled', createdAt: '2026-08-11T00:00:00.000Z' },
    ];

    const result = adaptMessages(source);
    expect(result[0].status).toBe('failed');
    expect(result[1].status).toBe('cancelled');
  });
});
