// Skill 管理的纯类型契约：SkillApiDTO。
// 叶子模块：只放类型，不 import 任何业务上层，无逻辑无副作用。
// 决策依据：ADR-008 §2、docs/external/openapi.yaml（components.schemas）。

/** skill 来源（openapi SkillApiDTO.source；以 string 起步，后端未约束枚举值集合） */
export type SkillSource = string;

/** 信任级别（openapi SkillApiDTO.trust；以 string 起步，后端未约束枚举值集合） */
export type SkillTrust = string;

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
  /** 是否启用（仅后端返回的只读状态，无启停接口，见 ADR-008） */
  enabled: boolean;
  /** 版本号 */
  version: string;
  /** 作者 */
  author: string;
  /** 创建时间戳 */
  created_at: number;
  /** 更新时间戳 */
  updated_at: number;
}