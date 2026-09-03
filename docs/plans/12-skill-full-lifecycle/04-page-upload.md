# 步骤 04：页面新增「上传技能」入口 + SkillUploadModal

> 文件：`src/pages/skill/index.tsx`、`src/pages/skill/index.module.less`、`src/pages/skill/skill-upload-modal.tsx`
> 依赖：[01-schemas](01-schemas.md)、[03-services](03-services.md)

---

## 目标

在 skill 页头部给「上传技能」按钮，点击弹出私有组件 `SkillUploadModal`：用 Semi-UI `Upload` 选择本地 skill 文件（多文件、必含 `SKILL.md`），可选填 `description`，提交经 `skillService.upload`（FormData）上传，成功后 Toast + 刷新列表。

---

## 模块结构

```
src/pages/skill/
├── index.tsx                 [改造] 头部 Space 加「上传技能」Button + 维护弹窗显隐态
├── index.module.less         [改造] 上传弹窗布局样式（kebab-case + Semi token）
└── skill-upload-modal.tsx    [新增] SkillUploadModal（props 回调式，不入 store）
```

---

## 核心定义

```tsx
// skill-upload-modal.tsx（伪代码）

export interface SkillUploadModalProps {
  /** 是否可见（由父页面控制） */
  visible: boolean;
  /** 关闭回调（父页面置 false） */
  onCancel: () => void;
  /** 提交回调：父页面调 skillService.upload 并处理 Toast；返回 Promise 供弹窗展示 loading */
  onUpload: (files: File[], description: string) => Promise<void>;
}

const SkillUploadModal: React.FC<SkillUploadModalProps> = (props) => {
  // fileList: UploadFile[]（Semi Upload 选中文件）
  // desc: string（Input.TextArea）
  // uploading: boolean（提交中 loading）
  // localError: string | null（SKILL.md 预检错误，如「缺少 SKILL.md」）

  // 提交：let files = fileList.map(f => f.file); SKILL.md 预检；调 props.onUpload(files, desc)
  //       onUpload reject → 展示错误；成功 → 关闭弹窗 + 由父页面刷新

  return (
    <Modal title="上传技能" visible onCancel={onCancel} footer={...}>
      {/* Semi <Upload>（多文件，beforeUpload 返回 false 阻止自动上传，收集文件） */}
      {/* 必含 SKILL.md 提示 + 本地预检 */}
      {/* <Input.TextArea> description（可选） */}
    </Modal>
  );
};

export default SkillUploadModal;
```

```tsx
// index.tsx 改造要点

// 新增状态
const [uploadVisible, setUploadVisible] = useState(false);

// 头部 Space（租户筛选右侧）追加
<Button size="small" icon={<IconPlus />} onClick={() => setUploadVisible(true)}>上传技能</Button>

// 渲染：上传中则禁用按钮防重复提交
<SkillUploadModal
  visible={uploadVisible}
  onCancel={() => setUploadVisible(false)}
  onUpload={async (files, description) => {
    setUploadVisible(false);            // 乐观关闭，弹窗内展示 loading 由页面承载亦可
    try {
      await skillService.upload(files, description);
      Toast.success('上传成功');
      await loadList();
    } catch (err) {
      Toast.error(err instanceof Error ? err.message : '上传失败');
    }
  }}
/>
```

---

## 调用关系

```
index.tsx ── SkillUploadModal(visible/onCancel/onUpload props)
                └── onUpload 回调 ──> skillService.upload ──> skillApi.upload(FormData)
                ── 成功 ──> loadList() 刷新
```

---

## 设计要点

1. **`SkillUploadModal` 为 pages 私有展示组件，props 回调式**：components 层不直接操作 services/stores（架构红线）；本次为页面内聚交互，放 `pages/skill/` 下由页面注入回调，`onUpload` 返回 Promise 以承载 loading 态，页面只负责数据请求与 Toast。
2. **本地 `SKILL.md` 预检**：上传前检查选中文件列表中是否含名为 `SKILL.md` 的项，缺失即 `localError` 阻止提交（openapi 后端 `422`「缺 SKILL.md」的前置拦截，减少无效请求）。真正的扩展名白名单/frontmatter/同名校验仍交后端 `422` 返回 Toast。
3. **Semi `Upload` + `beforeUpload` 返回 `false`**：避免自动上传产生无意义请求；仅收集选中文件，由「提交」按钮统一调 `onUpload`，符合「上传按钮显式触发」语义。
4. **提交中防重复**：`uploading` 态禁用提交按钮；父页面乐观关闭弹窗，结果以 Toast 呈现，避免连点。
5. **多文件逐项 `FormData.append('files', ...)`**：与 02 步骤的 `upload(files: File[])` 契合一端；尽管本期聚焦单技能上传，`File[]` 保留后端多文件能力。