/**
 * 编辑器偏好设置：由主进程持久化到 userData。
 * 这些设置不放 localStorage，避免开发端口变化、存储损坏等导致丢失。
 */
export interface EditorSettings {
  /** 是否开启 AI 行内续写提示 */
  aiInlineHintEnabled?: boolean
  /** 自定义行内续写系统提示词；空字符串表示使用内置默认 */
  aiInlineHintPrompt?: string
  /** 行内提示使用的 AI 服务配置 id；空字符串表示跟随 AI 写作面板 */
  aiInlineHintProfileId?: string
  /** 行内提示使用的模型；空字符串表示使用所选服务的默认模型 */
  aiInlineHintModel?: string
}

/** 自定义系统提示词的最大长度 */
export const EDITOR_SETTINGS_MAX_PROMPT_LENGTH = 4000

/** 服务配置 id 与模型名的最大长度 */
export const EDITOR_SETTINGS_MAX_MODEL_FIELD_LENGTH = 200
