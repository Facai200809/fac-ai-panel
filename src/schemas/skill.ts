// Skill 管理的纯类型契约：SkillApiDTO。
// 叶子模块：只放类型，不 import 任何业务上层，无逻辑无副作用。
// 决策依据：ADR-008 §2、docs/external/openapi.yaml（components.schemas）。

/** skill 来源（openapi SkillApiDTO.source；以 string 起步，后端未约束枚举值集合） */
export type SkillSource = string;

/** 信任级别（openapi SkillApiDTO.trust；以 string 起步，后端未约束枚举值集合） */
export type SkillTrust = string;

/**
 * skill 可见性（openapi Visibility：private | tenant | global；skill 允许 global，mcp 不允许）。
 * 用字面量联合而非 string：openapi 显式约束 enum，且页面用于 Select options 与 PATCH body，需确定值域。
 * 决策依据：ADR-013。
 */
export type SkillVisibility = 'private' | 'tenant' | 'global';

/**
 * 技能导入任务状态（openapi SkillImportStatusDto.status）。
 * zip 异步：pending（排队中）/ claimed（worker 解压校验中）/ completed（成功）/ failed（失败）。
 */
export type SkillImportStatus = 'pending' | 'claimed' | 'completed' | 'failed';

/** Skill 导入受理响应（openapi SkillImportAcceptResponse：上传 .zip 入队后立即返回 job_id，status 固定 "accepted"） */
export interface SkillImportAcceptResponse {
  /** 导入任务 ID（SnowflakeId，十进制字符串） */
  job_id: string;
  /** 固定为 "accepted"（异步受理确认） */
  status: 'accepted';
}

/** Skill 导入任务状态查询响应（openapi SkillImportStatusDto，用于轮询 GET /skill/import/{id}） */
export interface SkillImportStatusDto {
  /** 导入任务 ID（SnowflakeId） */
  job_id: string;
  /** 任务状态：pending / claimed / completed / failed */
  status: SkillImportStatus;
  /** 失败结果：错误信息（前端可直接展示）；仅 failed 存在 */
  error_message?: string | null;
  /** 成功结果：文件数；仅 completed 存在 */
  file_count?: number | null;
  /** 成功结果：skill name；仅 completed 存在 */
  skill_name?: string | null;
}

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
}