# 步骤 05：enabled 可交互启停 + 详情可见性编辑

> 文件：`src/pages/skill/index.tsx`、`src/pages/skill/index.module.less`
> 依赖：[01-schemas](01-schemas.md)、[03-services](03-services.md)

---

## 目标

将网格卡片与 Table 列表里的 `enabled` 只读 Tag 升级为**可交互 Switch**（翻转前二次确认，调 `skillService.setEnabled`）；在详情弹窗中新增**可见性（private | tenant | global）编辑**（`Select`，调 `skillService.setVisibility`）。

---

## 模块结构

```
src/pages/skill/
├── index.tsx                 [改造]
│   ├── EnabledSwitch 呈现（grid card 与 Table 列均替换 Tag）
│   ├── handleToggleEnabled(id, enabled)   [新增] Modal.confirm → setEnabled → refresh
│   ├── detail Select（可见性）→ handleChangeVisibility(id, value) [新增]
│   └── VISIBILITY_OPTIONS 本地常量
└── index.module.less         [改造] 详情可见性行 / 开关相关样式（kebab-case + Semi token）
```

---

## 核心定义

```tsx
// index.tsx（伪代码）

// 本地常量（不进入 schemas，见 01 设计要点2）
const VISIBILITY_OPTIONS: { label: string; value: SkillVisibility }[] = [
  { label: '私有(private)', value: 'private' },
  { label: '租户(tenant)', value: 'tenant' },
  { label: '全局(global)', value: 'global' },
];

// 启停：二次确认后调用
const handleToggleEnabled = useCallback((record: SkillApiDTO, next: boolean) => {
  Modal.confirm({
    title: next ? '启用确认' : '停用确认',
    content: `确定要${next ? '启用' : '停用'} skill「${record.name}」吗？`,
    onOk: async () => {
      try {
        await skillService.setEnabled(record.id, next);
        Toast.success(next ? '已启用' : '已停用');
        // 更新本地 detail 状态（若正展示）；并 loadList() 拉权威
        await loadList();
      } catch (err) {
        Toast.error(err instanceof Error ? err.message : '操作失败');
      }
    },
  });
}, [loadList]);

// 视图呈现：危险写操作需用户形态鲜活——Grid/Table 中 enabled 用 Switch（渲染禁用式以 pending 防重复点击）
// Switch checked={record.enabled} onChange={(e) => handleToggleEnabled(record, e)}

// 可见性编辑（详情 Modal 内）
const handleChangeVisibility = useCallback(async (id: string, visible: SkillVisibility) => {
  try {
    const fresh = await skillService.setVisibility(id, visible);
    setDetail(fresh);              // 刷新详情展示的权威值
    Toast.success('可见性已更新');
    await loadList();              // 列表权威同步
  } catch (err) {
    Toast.error(err instanceof Error ? err.message : '更新失败');
  }
}, [loadList]);

// 详情 Modal 底部追加可见性设置行（<Select> 绑定 detail?.visibility ?? 'private'）
<Select value={detail?.visibility} options={VISIBILITY_OPTIONS}
        onChange={(v) => detail && handleChangeVisibility(detail.id, v as SkillVisibility)} />
```

---

## 调用关系

```
Grid/Table logic: enabled Switch ──> handleToggleEnabled ──> setEnabled ──> skillApi.setEnabled
详情 Modal:       Select(visibility) ──> handleChangeVisibility ──> setVisibility ──> skillApi.setVisibility
                        └── 成功 ──> setDetail + loadList()
```

---

## 设计要点

1. **写操作全部二次确认**：`enabled` 翻转影响后端 catalog 构建，属敏感写操作——`Modal.confirm` 确认后再调 `setEnabled`；失败仅 Toast、不刷新（对齐既有 `remove` 的确认/刷新语义）。
2. **详情本地状态与权威刷新双轨**：`handleChangeVisibility` 先 `setDetail(fresh)` 让弹窗显示该方法返回的权威 `SkillApiDTO`，再 `loadList()` 同步列表——与既有详情「先用列表数据、`getById` 异步覆盖」的衔接一致，避免 Select 值闪烁。
3. **判空守卫**：`detail` 可能为 `null`，可见性行仅在 `detail` 非空时渲染；onChange 内 `detail &&` 短路，避免空引用（对 appenze codesome 的 coding-rule 禁止 `!` 非空断言）。
4. **Switch 用受控 `checked` + onClick 前确认**：Semi `Switch` 的 `onChange` 里确认弹窗，确认后再真正调接口；未确认时不改 UI（本地状态仍随后端权威刷新），避免「UI 先翻转但后端失败」的假交互。
5. **`SkillVisibility` 联合类型保证 Select 值域**：`onChange` 返回值用 `as SkillVisibility` 收窄（配合 `VISIBILITY_OPTIONS.value` 已限定三值，安全），不引入 `as any`。