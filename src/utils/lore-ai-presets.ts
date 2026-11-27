/**
 * AI 服务预设：内置常见厂商的 OpenAI 兼容地址与默认模型。
 * 预设只用于快速填充表单，用户保存前仍可修改任意字段。
 */
import type { LoreAIProfileTier } from './lore-ai'

export interface LoreAIPreset {
  id: string
  /** 预设名称，同时作为新建配置的默认名称 */
  name: string
  baseUrl: string
  /** 默认模型；留空表示由用户填写（例如 LM Studio 的本地模型） */
  model: string
  tier: LoreAIProfileTier
  /** 是否通常需要 API Key；本地服务为 false */
  requiresApiKey: boolean
  /** 一句话说明，展示在预设选择框下方 */
  description: string
}

/** 内置预设列表；最后一项“自定义”用于完全手动填写 */
export const LORE_AI_PRESETS: LoreAIPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    tier: 'economy',
    requiresApiKey: true,
    description: '性价比高，适合长文本章节提取'
  },
  {
    id: 'qwen',
    name: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-turbo',
    tier: 'economy',
    requiresApiKey: true,
    description: '阿里云百炼，响应快、价格低'
  },
  {
    id: 'hunyuan',
    name: '腾讯混元',
    baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1',
    model: 'hunyuan-turbos-latest',
    tier: 'economy',
    requiresApiKey: true,
    description: '腾讯云混元，国内直连'
  },
  {
    id: 'glm',
    name: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    tier: 'free',
    requiresApiKey: true,
    description: 'glm-4-flash 提供免费额度'
  },
  {
    id: 'kimi',
    name: 'Moonshot Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k',
    tier: 'economy',
    requiresApiKey: true,
    description: '长上下文表现稳定'
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct',
    tier: 'free',
    requiresApiKey: true,
    description: '聚合多种开源模型，部分模型免费'
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    tier: 'economy',
    requiresApiKey: true,
    description: '需要可访问 OpenAI 的网络环境'
  },
  {
    id: 'agnes',
    name: 'Agnes',
    baseUrl: 'https://apihub.agnes-ai.com/v1',
    model: 'agnes-2.5-flash',
    tier: 'free',
    requiresApiKey: true,
    description: '免费 AI 网关，兼容 OpenAI 接口'
  },
  {
    id: 'ollama',
    name: 'Ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5:7b',
    tier: 'free',
    requiresApiKey: false,
    description: '本地模型，无需 API Key，需先启动 Ollama'
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    // 本地模型名称由 LM Studio 中已加载的模型决定，这里留空由用户填写
    model: '',
    tier: 'free',
    requiresApiKey: false,
    description: '本地模型，填写 LM Studio 中已加载的模型名称'
  },
  {
    id: 'custom',
    name: '自定义',
    baseUrl: '',
    model: '',
    tier: 'economy',
    requiresApiKey: true,
    description: '手动填写任意兼容 OpenAI 接口的服务地址'
  }
]

/** 根据 id 查找预设；找不到时返回 undefined */
export function findLoreAIPreset(presetId?: string): LoreAIPreset | undefined {
  if (!presetId) return undefined
  return LORE_AI_PRESETS.find((preset) => preset.id === presetId)
}
