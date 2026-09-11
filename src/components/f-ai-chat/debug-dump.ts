// ⚠️ 临时联调埋点（非交付代码，勿合并进主干）
// 目的：把真正交给 Semi AIChatDialogue 的 chats 打平成 console.table，
//       用于观察「一个 batch 合成一条消息后，content 里到底平铺了多少项、各自什么类型」，
//       作为讨论折叠 / 隐藏渲染方案的依据。
// 移除方式：删除本文件 + 删掉 f-ai-chat/index.tsx 里的 import 与那一处 useEffect。
// selfcheck:ignore-contract 纯调试埋点，不改变可观测行为
// selfcheck:ignore-coverage 临时文件，无需测试
import type { AIChatDialogueProps } from '@douyinfe/semi-ui/lib/es/aiChatDialogue/interface';

declare global {
  interface Window {
    /** 临时调试：最近一次 chats 快照（结构化，便于从浏览器外部读取） */
    __chatsDump?: {
      messageCount: number;
      itemTotal: number;
      typeCount: Record<string, number>;
      rows: Array<Record<string, string | number>>;
    };
  }
}

/** Semi chats 列表类型 */
type SemiChats = AIChatDialogueProps['chats'];

/** 宽松的内容项形状（仅调试用，不做运行时校验） */
interface LooseItem {
  type?: string;
  name?: string;
  id?: string;
  call_id?: string;
  count?: number;
  content?: Array<{ text?: string }>;
  result?: string;
  is_error?: boolean;
  artifacts?: Array<{ path?: string }>;
}

/** 取内容项的文本块拼接（message / reasoning 用） */
function itemText(item: LooseItem): string {
  if (!Array.isArray(item.content)) return '';
  return item.content.map((c) => c?.text ?? '').join('');
}

/** 内容项的「体量」描述：文本类给字数，工具类给 result 长度，产物给条目数 */
function itemSize(item: LooseItem): string {
  switch (item.type) {
    case 'message':
    case 'reasoning':
      return `text:${itemText(item).length}`;
    case 'tool_call':
    case 'ask_user':
      return item.result === undefined ? 'no-result' : `result:${item.result.length}`;
    case 'artifact':
      return `artifacts:${Array.isArray(item.artifacts) ? item.artifacts.length : 0}`;
    default:
      return '-';
  }
}

/** 预览串：文本类截 40 字；工具类显示工具名；产物显示首个 path */
function itemPreview(item: LooseItem): string {
  if (item.type === 'message' || item.type === 'reasoning') {
    return itemText(item).replace(/\s+/g, ' ').slice(0, 40);
  }
  if (item.type === 'tool_call') return item.name ?? '';
  if (item.type === 'ask_user') return 'ask_user';
  if (item.type === 'artifact') return item.artifacts?.[0]?.path ?? '';
  return '';
}

/**
 * 打印一份 chats 快照：每条消息一行，content 里每个 ContentItem 再展开一行。
 * 同时输出「消息条数 / 内容项总数 / 各类型计数」，便于一眼看出折叠空间。
 */
export function dumpChats(chats: SemiChats): void {
  const list = chats ?? [];
  const rows: Array<Record<string, string | number>> = [];
  const typeCount: Record<string, number> = {};
  let itemTotal = 0;

  list.forEach((msg, mi) => {
    const base = { 消息序号: mi, 消息ID: msg.id, 角色: msg.role, 状态: String(msg.status ?? '') };
    if (typeof msg.content === 'string' || !Array.isArray(msg.content)) {
      rows.push({ ...base, 项序号: '-', 项类型: 'TEXT(整串)', 体量: `text:${String(msg.content ?? '').length}`, 项ID: '', 预览: String(msg.content ?? '').slice(0, 40) });
      return;
    }
    msg.content.forEach((raw, ii) => {
      const item = raw as LooseItem;
      const type = item.type ?? '?';
      typeCount[type] = (typeCount[type] ?? 0) + 1;
      itemTotal += 1;
      rows.push({
        ...base,
        项序号: ii,
        项类型: type,
        体量: itemSize(item),
        项ID: item.id ?? item.call_id ?? '',
        预览: itemPreview(item),
      });
    });
  });

  // 结构化快照挂到 window：便于从浏览器外部（eval）读取原始形状做分析
  window.__chatsDump = { messageCount: list.length, itemTotal, typeCount, rows };

  // eslint-disable-next-line no-console
  console.groupCollapsed(
    `[chats 快照] 消息 ${list.length} 条 / 内容项 ${itemTotal} 个 / ${JSON.stringify(typeCount)}`,
  );
  // eslint-disable-next-line no-console
  console.table(rows);
  // eslint-disable-next-line no-console
  console.log('[chats 原始值]', chats);
  // eslint-disable-next-line no-console
  console.groupEnd();
}
