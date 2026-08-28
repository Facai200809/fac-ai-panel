# 步骤 6：chat 模型选择接入真实 `/models` 列表

> 文件：`src/components/f-ai-chat/types.ts`、`src/components/f-ai-chat/input-configure-area.tsx`、`src/components/f-ai-chat/index.tsx`、`src/pages/chat/index.tsx`
> 依赖：[步骤 3](./03-services.md)

## 目标

将 chat 输入框配置区的模型选择从静态占位（`gpt-4o` / `claude-3.5`）切换到后端 `/models` 精简列表，落实「不支持 BYOK」：普通用户只能选超管配置的模型、前端无任何个人 api-key 配置入口。数据流遵守 `components 禁止依赖 services` 红线：pages 拉 `/models` → 经 FAiChat props 注入 → `InputConfigureArea` 消费。

## 模块结构

```
src/pages/chat/index.tsx                          ← 修改：挂载时 modelService.listOptions() 拉取，注入 FAiChat
src/components/f-ai-chat/
├── types.ts                   ← 修改：FAiChatProps 增 modelOptions?: ModelSelectOption[]
├── index.tsx                  ← 修改：renderConfigureArea 下传 modelOptions
└── input-configure-area.tsx   ← 修改：模型控件 optionList 改用 props 注入，移除静态 MODEL_OPTIONS
```

## 核心定义

```tsx
// src/components/f-ai-chat/types.ts（修改）
import type { ModelSelectOption } from '@/schemas/model';

interface FAiChatProps {
  // ...（既有多项保留）
  /** 模型选择选项（登录用户可见 /models 精简列表；由 pages 从 services/model 拉取注入。空/缺省时模型控件默认项） */
  modelOptions?: ModelSelectOption[];

  /** 当前选中模型（受控联调：pages 把它作为 createConversation 的 model 参数） */
  selectedModelId?: string;
  /** 模型选择变更回调（可选，pages 据此同步选中模型并用于会话创建 model 参数） */
  onModelSelect?: (modelId: string) => void;
}
```

```tsx
// src/components/f-ai-chat/input-configure-area.tsx（修改）
interface InputConfigureAreaProps {
  modelOptions?: ModelSelectOption[];
  value?: string;                              // 当前选中 model_id
  onChange?: (modelId: string) => void;
}
const InputConfigureArea: React.FC<InputConfigureAreaProps> = ({ modelOptions = [], value, onChange }) => {
  const { Configure } = AIChatInput;
  // 模型控件：optionList 来自 props；无数据时为空态（空列表不渲染占位 gpt-4o/claude-3.5）
  return (
    <Configure.Select
      field="model"
      value={value}
      placeholder="选择模型"
      style={{ width: 160 }}
      optionList={modelOptions}
      onChange={onChange}
    />
    // ...（MCP / Skill / Agent 保持原样占位，本期不动）
  );
};
```

```tsx
// src/components/f-ai-chat/index.tsx（修改）
// renderConfigureArea 处：把 pages 注入的 modelOptions/value/onModelSelect 下传
renderConfigureArea={() => (
  <InputConfigureArea
    modelOptions={modelOptions}
    value={selectedModelId}
    onChange={onModelSelect}
  />
)}
```

```tsx
// src/pages/chat/index.tsx（修改）
import { modelService } from '@/services/model';

const [modelOptions, setModelOptions] = useState<ModelSelectOption[]>([]);
const [modelId, setModelId] = useState<string>('');   // 与 FAiChat selectedModelId 联动

// 挂载时拉一次 /models（不随会话切换重拉）
useEffect(() => { const t = setTimeout(() => { void modelService.listOptions().then(setModelOptions); }, 0); return () => clearTimeout(t); }, []);

// 构造 agent：把当前选中 modelId 经 createAgent 的 model 选项注入惰性建会话（覆盖 DEFAULT_MODEL）
const agent = useMemo(
  () => (token ? chatService.createAgent(chatKey, token, {
      onConversationCreated: handleConversationCreated,
      model: modelId,   // ← 新增：选中模型用于惰性建会话；chat-agent 闭包捕获
  }) : null),
  [token, chatKey, handleConversationCreated, modelId],   // ← modelId 进依赖，选中变化重建 agent
);
```

> 注：让「选中模型生效」的关键链路在 `services/chat.ts` 的 `createAgent`：新增 `model?` 选项并在 `createConversation` 闭包内捕获，作为新建会话的 `model` 参数（见步骤 03）。`chat-agent.ts` 本身零改动——它不感知 model，只调注入的闭包。

## 调用关系

```
pages/chat ─► modelService.listOptions() ─► apis/model.listOptions ─► GET /models → ModelSelectOption[]
pages/chat ─► <FAiChat modelOptions={modelOptions} selectedModelId={modelId} onModelSelect={setModelId} />
FAiChat(index) ─► InputConfigureArea(modelOptions/…)
发送消息 ─► onModelSelect 记录 modelId ─► createConversation({ model: modelId })
```

## 设计要点

1. **数据流向红线**：`modelService.listOptions()` 在 `pages/chat` 拉取，经 `FAiChatProps.modelOptions` 注入；`input-configure-area.tsx` 仅消费 props，不 import services（对齐 components 红线与 ADR-011 §5）。
2. **移除静态模型占位**：删除 `MODEL_OPTIONS` 中的 `gpt-4o`/`claude-3.5`，模型控件完全由后端 `/models` 驱动；MCP / Skill / Agent 占位保持（非本期范围）。
3. **受控联动**：`selectedModelId` + `onModelSelect` 使选中模型可被 chat 页面读取，用于覆盖 `DEFAULT_MODEL`；`DEFAULT_MODEL` 仅兜底（无选择时）。
4. **零 key 心智**：`/models` 只返回超管启用的模型且不含任何密钥，前端选择控件也无 api-key 字段——「不支持 BYOK」闭环完成。
5. **契约同步**：本改动升级 `spec/f-ai-chat.md` §输入框配置区（纯占位 → 接真实数据），明细见步骤 7。
6. `selectedModelId`/`onModelSelect` 设为可选，保证 FAiChat 最小用法（仅传 agent）仍可用、不影响既有测试（f-ai-chat.test.tsx 只断言 `renderConfigureArea` 为函数）。