// Skill 管理的纯类型契约：SkillApiDTO。
// 叶子模块：只放类型，不 import 任何业务上层，无逻辑无副作用。
// 决策依据：ADR-008 §2、docs/external/openapi.yaml（components.schemas）。

/** skill 来源（openapi SkillApiDTO.source；以 string 起步，后端未约束枚举值集合） */
export type SkillSource = string;

/** 信任级别（openapi SkillTrustLevel：high | medium | low） */
export type SkillTrust = 'high' | 'medium' | 'low';

/** 创建时信任级可空（SkillCreateRequest.trust_level，缺省 medium） */
export type SkillTrustLevel = SkillTrust;

/**
 * skill 可见性（openapi Visibility：private | tenant | global；skill 允许 global，mcp 不允许）。
 * 用字面量联合而非 string：openapi 显式约束 enum，且页面用于 Select options 与 PATCH body，需确定值域。
 * 决策依据：ADR-013。
 */
export type SkillVisibility = 'private' | 'tenant' | 'global';

/**
 * Skill API 响应 DTO（对应 openapi SkillApiDTO）。
 * openapi 将 id 声明为 integer/int64，但项目既有约定统一定义为 string
 * （雪花 ID 十进制字符串，后端序列化为 string），此处沿用以免前后端精度/类型混用。
 */
export interface SkillApiDTO {
  /** skill ID（int64 序列化为 string，对齐项目既有约定） */
  id: string;
  /** skill 名称 */
  name: string;
  /** 描述（可空） */
  description: string | null;
  /** 来源（如文件系统导入路径标识） */
  source: SkillSource;
  /** 信任级别 */
  trust: SkillTrust;
  /** 是否启用（后端返回的启用状态，对应 PUT /skill/{id}/enable|disable 启停接口，见 ADR-013） */
  enabled: boolean;
  /** 版本号 */
  version: string;
  /** 作者 */
  author: string;
  /** 创建时间戳 */
  created_at: number;
  /** 更新时间戳 */
  updated_at: number;
  /**
   * 可见性（openapi SkillApiDTO 未声明该字段，SkillMeta 有；此处可选声明以支撑详情可见性回显/编辑，缺失回退 private，ADR-013）。
   */
  visibility?: SkillVisibility;
  /** 激活期间允许使用的工具白名单（nil = 未声明，按默认策略） */
  allowed_tools?: string[] | null;
}

/**
 * 创建 skill 请求体（openapi SkillCreateRequest，POST /skill/create，JSON 直填）。
 * 配 POST /skill/preview：先解析 zip 回填，用户二次编辑确认后落库。
 */
export interface SkillCreateRequest {
  /** 技能名（1-64 字符，小写字母数字+连字符，须与目录名一致） */
  name: string;
  /** 描述（1-1024 字符，非空） */
  description: string;
  /** 信任级（缺省 medium） */
  trust_level?: SkillTrust | null;
  /** 版本（缺省 "0.0.0"） */
  version?: string | null;
  /** 作者（缺省 "unknown"） */
  author?: string | null;
  /** 可见性（缺省 tenant） */
  visibility?: SkillVisibility | null;
  /** 激活期间允许使用的工具白名单 */
  allowed_tools?: string[] | null;
  /** 技能目录绝对路径（必传，须来自 POST /skill/preview 返回的 base_dir，落库不再二次解析 zip） */
  base_dir: string;
}

/**
 * 更新 skill 请求体（openapi SkillUpdateRequest，PUT /skill/{id}）。
 * 字段缺省则不更新对应元数据。
 */
export interface SkillUpdateRequest {
  /** 技能名（改 name 时同步重命名技能目录） */
  name?: string | null;
  description?: string | null;
  trust_level?: SkillTrust | null;
  version?: string | null;
  author?: string | null;
  visibility?: SkillVisibility | null;
  allowed_tools?: string[] | null;
  /** 技能目录绝对路径（可选，须来自 preview 返回的 base_dir；传入时以此为准，改名时清除旧目录） */
  base_dir?: string | null;
}

/**
 * 预览解析响应（openapi SkillPreviewResponse，POST /skill/preview）。
 * zip 只解析校验不落库，返回可回填表单的字段。
 */
export interface SkillPreviewResponse {
  name: string;
  description: string;
  version: string;
  author: string;
  /** 前端二次编辑的信任级默认值（tenant 来源，固定 "medium"） */
  trust_level: SkillTrust;
  /** 前端二次编辑的可见性默认值（固定 "tenant"） */
  visibility: SkillVisibility;
  /** zip 中有效文件数 */
  file_count: number;
  allowed_tools?: string[] | null;
  /** 落盘后的技能根目录绝对路径（存起来，提交时带回 POST /skill/create 的 base_dir 落库） */
  base_dir: string;
}