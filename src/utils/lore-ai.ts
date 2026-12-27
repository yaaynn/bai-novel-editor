/**
 * AI 设定提取的共享类型与常量。
 * 主进程负责调用模型，渲染层只拿候选结果，不接触 API Key。
 */

/**
 * AI 任务类型：
 * - extract：章节提取（文本长、较重）
 * - complete：设定补全（单条、较轻）
 * - writing：正文写作（续写/润色等，使用编辑器选区）
 */
export type LoreAITask = 'extract' | 'complete' | 'writing'

/** 配置档位：用于区分免费 / 经济 / 高性能模型，方便按任务挑选 */
export type LoreAIProfileTier = 'free' | 'economy' | 'premium'

/** 任务中文名：界面选择配置时展示 */
export const LORE_AI_TASK_LABELS: Record<LoreAITask, string> = {
  extract: '章节提取',
  complete: '设定补全',
  writing: 'AI 写作'
}

/** 档位中文名 */
export const LORE_AI_TIER_LABELS: Record<LoreAIProfileTier, string> = {
  free: '免费',
  economy: '经济',
  premium: '高性能'
}

/** 渲染层可见的 AI 配置（不包含密钥明文） */
export interface LoreAIProfile {
  id: string
  name: string
  baseUrl: string
  model: string
  /** 来源预设 id；用户手动填写时为空 */
  presetId?: string
  tier: LoreAIProfileTier
  /** 是否已经保存过 API Key；本地服务可以为 false */
  hasApiKey: boolean
  /** 扫描后额外启用的模型；配置自身的 model 始终可用 */
  enabledModels: string[]
}

/** 提示词版本：内置版本只读，用户可在其基础上复制新版本 */
export interface LoreAIPromptVersion {
  id: string
  name: string
  content: string
  /** 内置版本不可编辑、不可删除 */
  builtIn: boolean
  updatedAt: number
}

/** 单个任务的提示词版本集合 */
export interface LoreAIPromptTask {
  versions: LoreAIPromptVersion[]
  /** 当前使用的版本 id */
  defaultId: string
}

/** 代理模式：跟随系统或使用自定义地址 */
export type LoreAIProxyMode = 'system' | 'custom'

/** 渲染层可见的代理设置（不包含密码明文） */
export interface LoreAIProxySettings {
  /** 总开关；关闭时始终直连，配置保留 */
  enabled: boolean
  mode: LoreAIProxyMode
  /** 自定义代理地址，支持 http / https / socks5 */
  url: string
  /** 代理认证用户名 */
  username: string
  /** 是否已保存代理密码 */
  hasPassword: boolean
}

/** 保存代理设置的输入 */
export interface LoreAIProxyInput {
  enabled: boolean
  mode: LoreAIProxyMode
  url: string
  username?: string
  /** 新密码；留空表示保持原密码 */
  password?: string
  /** 清除已保存的密码 */
  clearPassword?: boolean
}

/** 完整 AI 设置（version 固定为 4） */
export interface LoreAISettings {
  version: 4
  profiles: LoreAIProfile[]
  /** 每个任务默认使用的配置 id；null 表示未选择 */
  defaults: Record<LoreAITask, string | null>
  prompts: Record<LoreAITask, LoreAIPromptTask>
  /** 全局网络代理 */
  proxy: LoreAIProxySettings
}

/** 保存/更新配置的输入 */
export interface LoreAIProfileInput {
  /** 为空表示新增配置 */
  id?: string
  name: string
  baseUrl: string
  model: string
  presetId?: string
  tier: LoreAIProfileTier
  /** 新输入的密钥；留空表示保持原密钥 */
  apiKey?: string
  /** 清除已保存的密钥 */
  clearApiKey?: boolean
  /** 扫描后额外启用的模型；不传表示保持原值 */
  enabledModels?: string[]
}

/** 保存/更新提示词版本的输入 */
export interface LoreAIPromptInput {
  /** 为空表示新增版本 */
  id?: string
  name: string
  content: string
}

/**
 * 设置变更操作：配置与提示词的增删改都通过同一次保存落盘，
 * 主进程完成校验后返回最新设置，界面无需自己维护索引。
 */
export type LoreAISettingsMutation =
  | { type: 'save-profile'; profile: LoreAIProfileInput }
  | { type: 'delete-profile'; profileId: string }
  | { type: 'set-default-profile'; task: LoreAITask; profileId: string | null }
  | { type: 'save-prompt'; task: LoreAITask; prompt: LoreAIPromptInput }
  | { type: 'delete-prompt'; task: LoreAITask; versionId: string }
  | { type: 'set-default-prompt'; task: LoreAITask; versionId: string }
  | { type: 'save-proxy'; proxy: LoreAIProxyInput }

/** 保存设置的结果；成功后返回最新完整设置 */
export interface LoreAISaveSettingsResult {
  success: boolean
  error?: string
  settings?: LoreAISettings
}

/** 扫描提供商模型列表的请求 */
export interface LoreAIModelListRequest {
  /** 已保存配置 id：表单未填写新密钥时使用其已保存密钥 */
  profileId?: string
  baseUrl: string
  /** 表单中新填写的密钥；留空时回退到已保存密钥 */
  apiKey?: string
}

/** 扫描提供商模型列表的结果 */
export interface LoreAIModelListResult {
  success: boolean
  error?: string
  models?: string[]
}

/** 测试代理连接的请求：可携带尚未保存的代理配置 */
export interface LoreAIProxyTestRequest {
  proxy: LoreAIProxyInput
  /** 测试目标地址，默认使用轻量连通性地址 */
  targetUrl?: string
}

/** 测试代理连接的结果 */
export interface LoreAIProxyTestResult {
  success: boolean
  error?: string
  /** HTTP 状态码；网络层失败时为空 */
  status?: number
  /** 请求耗时（毫秒） */
  latencyMs?: number
}

/** 读取系统代理的结果 */
export interface LoreAIProxyResolveResult {
  success: boolean
  /** 可直接填入自定义地址框的代理 URL */
  proxyUrl?: string
  /** 系统返回的原始代理字符串 */
  raw?: string
  /** 系统当前为直连 */
  direct?: boolean
  error?: string
}

/** AI 返回的设定候选 */
export interface LoreAICandidate {
  name: string
  /** 映射后的类型 key；无法判断时为空字符串，由界面选择 */
  typeKey: string
  aliases: string[]
  summary: string
  description: string
}

/** 提取请求：章节文本 + 已有设定名称（用于去重） */
export interface LoreAIExtractRequest {
  text: string
  existingNames: string[]
}

export interface LoreAIExtractResult {
  success: boolean
  error?: string
  candidates?: LoreAICandidate[]
}

/** 单次提取的最大文本长度，避免超出模型上下文 */
export const LORE_AI_MAX_TEXT_LENGTH = 24000

/** AI 补全请求：基于已有设定信息补全别名、简介与详情 */
export interface LoreAICompleteRequest {
  name: string
  /** 类型中文名，帮助模型理解设定性质 */
  typeLabel: string
  aliases: string[]
  summary: string
  description: string
  /** 其它设定已有的名称与别名：用于过滤会产生冲突的别名建议 */
  existingTerms: string[]
}

/** AI 补全建议 */
export interface LoreAICompleteProposal {
  aliases: string[]
  summary: string
  description: string
}

export interface LoreAICompleteResult {
  success: boolean
  error?: string
  proposal?: LoreAICompleteProposal
}

/** 别名数量上限，避免建议过多干扰写作提示 */
export const LORE_AI_COMPLETE_MAX_ALIASES = 8

/** 一句话简介长度上限 */
export const LORE_AI_COMPLETE_MAX_SUMMARY_LENGTH = 80

/** 详情长度上限，避免一次写入过多内容 */
export const LORE_AI_COMPLETE_MAX_DESCRIPTION_LENGTH = 2000

/** 单个提示词版本的最大长度 */
export const LORE_AI_PROMPT_MAX_LENGTH = 8000

/** 每个任务最多保留的提示词版本数 */
export const LORE_AI_PROMPT_MAX_VERSIONS = 50
