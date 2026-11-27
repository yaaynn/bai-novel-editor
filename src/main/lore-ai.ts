import { app, safeStorage } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import {
  LORE_AI_COMPLETE_MAX_ALIASES,
  LORE_AI_COMPLETE_MAX_DESCRIPTION_LENGTH,
  LORE_AI_COMPLETE_MAX_SUMMARY_LENGTH,
  LORE_AI_MAX_TEXT_LENGTH,
  LORE_AI_PROMPT_MAX_LENGTH,
  LORE_AI_PROMPT_MAX_VERSIONS,
  type LoreAICandidate,
  type LoreAICompleteProposal,
  type LoreAICompleteRequest,
  type LoreAICompleteResult,
  type LoreAIExtractRequest,
  type LoreAIExtractResult,
  type LoreAIModelListRequest,
  type LoreAIModelListResult,
  type LoreAIProfileInput,
  type LoreAIProfileTier,
  type LoreAIPromptInput,
  type LoreAISaveSettingsResult,
  type LoreAISettings,
  type LoreAISettingsMutation,
  type LoreAITask
} from '../utils/lore-ai'
import { LORE_AI_BUILTIN_PROMPTS } from '../utils/lore-ai-prompts'
import {
  AI_WRITING_MAX_CONTEXT_LENGTH,
  AI_WRITING_MAX_HISTORY,
  AI_WRITING_MAX_MESSAGE_LENGTH,
  AI_WRITING_MAX_SELECTION_LENGTH,
  AI_WRITING_SELECTION_MODES,
  type AIWritingChatMessage,
  type AIWritingMode,
  type AIWritingStreamEvent,
  type AIWritingStreamRequest,
  type AIWritingStreamStartResult
} from '../utils/ai-writing'

/** 磁盘上保存的 AI 配置（密钥为 safeStorage 加密后的 base64） */
interface StoredProfile {
  id: string
  name: string
  baseUrl: string
  model: string
  presetId?: string
  tier: LoreAIProfileTier
  encryptedApiKey?: string
  /** 扫描后额外启用的模型；配置自身的 model 始终可用 */
  enabledModels: string[]
}

/** 磁盘上保存的提示词版本 */
interface StoredPromptVersion {
  id: string
  name: string
  content: string
  /** 内置版本只读，不允许修改或删除 */
  builtIn: boolean
  updatedAt: number
}

/** 单个任务的提示词版本集合 */
interface StoredPromptTask {
  versions: StoredPromptVersion[]
  defaultId: string
}

/** 当前设置文件结构（v3） */
interface StoredLoreAISettings {
  version: 3
  profiles: StoredProfile[]
  defaults: Record<LoreAITask, string | null>
  prompts: Record<LoreAITask, StoredPromptTask>
}

/** 旧版扁平结构，仅用于迁移，不再写入 */
interface LegacyLoreAISettings {
  baseUrl?: unknown
  model?: unknown
  encryptedApiKey?: unknown
}

/** 所有合法任务类型 */
const VALID_TASKS: LoreAITask[] = ['extract', 'complete', 'writing']

/** 所有合法档位 */
const VALID_TIERS: LoreAIProfileTier[] = ['free', 'economy', 'premium']

/** 类型中文名/英文名到类型 key 的映射 */
const TYPE_KEY_MAP: Record<string, string> = {
  character: 'character',
  人物: 'character',
  角色: 'character',
  scene: 'scene',
  场景: 'scene',
  地点: 'scene',
  equipment: 'equipment',
  装备: 'equipment',
  物品: 'equipment',
  武器: 'equipment',
  skill: 'skill',
  技能: 'skill',
  功法: 'skill',
  能力: 'skill',
  faction: 'faction',
  势力: 'faction',
  组织: 'faction',
  门派: 'faction'
}

/** 判断值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** AI 设置文件路径（用户数据目录，不放在小说工作区） */
function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'lore-ai-settings.json')
}

/** 生成配置/提示词的唯一 id */
function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

/** 把档位字符串规范化为合法值，非法值回退“经济” */
function normalizeTier(value: unknown): LoreAIProfileTier {
  return typeof value === 'string' && (VALID_TIERS as string[]).includes(value)
    ? (value as LoreAIProfileTier)
    : 'economy'
}

/** 规范化启用的模型列表：去空、去重并限制数量 */
function normalizeEnabledModels(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const models: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const model = item.trim()
    if (!model || seen.has(model)) continue
    seen.add(model)
    models.push(model)
    if (models.length >= 200) break
  }
  return models
}

/** 校验并规范化 Base URL；非法时返回 null */
function normalizeBaseUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().replace(/\/+$/, '')
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return trimmed
  } catch {
    return null
  }
}

/** 创建内置提示词版本；updatedAt 为 0 表示随代码更新 */
function createBuiltinVersion(task: LoreAITask): StoredPromptVersion {
  const builtin = LORE_AI_BUILTIN_PROMPTS[task]
  return {
    id: builtin.id,
    name: builtin.name,
    content: builtin.content,
    builtIn: true,
    updatedAt: 0
  }
}

/** 创建单个任务的默认提示词集合：仅含内置版本 */
function createBuiltinPromptTask(task: LoreAITask): StoredPromptTask {
  const builtin = createBuiltinVersion(task)
  return { versions: [builtin], defaultId: builtin.id }
}

/** 创建空设置：没有配置，提示词使用内置版本 */
function createDefaultSettings(): StoredLoreAISettings {
  return {
    version: 3,
    profiles: [],
    defaults: { extract: null, complete: null, writing: null },
    prompts: {
      extract: createBuiltinPromptTask('extract'),
      complete: createBuiltinPromptTask('complete'),
      writing: createBuiltinPromptTask('writing')
    }
  }
}

/** 规范化单个任务下保存的提示词集合，确保内置版本始终存在 */
function normalizePromptTask(task: LoreAITask, raw: unknown): StoredPromptTask {
  const builtin = createBuiltinVersion(task)
  const versions: StoredPromptVersion[] = [builtin]
  const usedIds = new Set<string>([builtin.id])

  if (isRecord(raw) && Array.isArray(raw.versions)) {
    for (const item of raw.versions) {
      if (!isRecord(item)) continue
      // 内置版本统一使用代码中的最新内容，忽略磁盘上的副本
      if (item.builtIn) continue
      const content = typeof item.content === 'string' ? item.content.trim() : ''
      if (!content || content.length > LORE_AI_PROMPT_MAX_LENGTH) continue
      const id =
        typeof item.id === 'string' && item.id.trim() ? item.id.trim() : createId(`prompt_${task}`)
      if (usedIds.has(id)) continue
      usedIds.add(id)
      versions.push({
        id,
        name:
          typeof item.name === 'string' && item.name.trim()
            ? item.name.trim()
            : `版本 ${versions.length}`,
        content,
        builtIn: false,
        updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : 0
      })
      if (versions.length >= LORE_AI_PROMPT_MAX_VERSIONS) break
    }
  }

  // 默认版本必须存在，否则回退到内置版本
  const defaultId =
    isRecord(raw) &&
    typeof raw.defaultId === 'string' &&
    versions.some((version) => version.id === raw.defaultId)
      ? raw.defaultId
      : builtin.id

  return { versions, defaultId }
}

/** 规范化 v3 设置，丢弃损坏或不合法的条目 */
function normalizeStoredSettings(raw: Record<string, unknown>): StoredLoreAISettings {
  const settings = createDefaultSettings()
  const usedIds = new Set<string>()

  if (Array.isArray(raw.profiles)) {
    for (const item of raw.profiles) {
      if (!isRecord(item)) continue
      const baseUrl = normalizeBaseUrl(item.baseUrl)
      const model = typeof item.model === 'string' ? item.model.trim() : ''
      if (!baseUrl || !model) continue

      let id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : createId('profile')
      // id 冲突时重新生成，避免覆盖已有配置
      if (usedIds.has(id)) id = createId('profile')
      usedIds.add(id)

      settings.profiles.push({
        id,
        name:
          typeof item.name === 'string' && item.name.trim()
            ? item.name.trim()
            : `配置 ${settings.profiles.length + 1}`,
        baseUrl,
        model,
        presetId:
          typeof item.presetId === 'string' && item.presetId.trim()
            ? item.presetId.trim()
            : undefined,
        tier: normalizeTier(item.tier),
        encryptedApiKey:
          typeof item.encryptedApiKey === 'string' && item.encryptedApiKey
            ? item.encryptedApiKey
            : undefined,
        enabledModels: normalizeEnabledModels(item.enabledModels)
      })
    }
  }

  const defaults = isRecord(raw.defaults) ? raw.defaults : {}
  for (const task of VALID_TASKS) {
    const value = defaults[task]
    settings.defaults[task] =
      typeof value === 'string' && settings.profiles.some((profile) => profile.id === value)
        ? value
        : null
  }

  const prompts = isRecord(raw.prompts) ? raw.prompts : {}
  settings.prompts.extract = normalizePromptTask('extract', prompts.extract)
  settings.prompts.complete = normalizePromptTask('complete', prompts.complete)
  settings.prompts.writing = normalizePromptTask('writing', prompts.writing)

  return settings
}

/** 把旧版扁平配置迁移为 v3：保留原有地址、模型和加密密钥 */
function migrateLegacySettings(raw: unknown): StoredLoreAISettings {
  const settings = createDefaultSettings()
  if (!isRecord(raw)) return settings

  const legacy = raw as LegacyLoreAISettings
  const baseUrl = normalizeBaseUrl(legacy.baseUrl)
  const model = typeof legacy.model === 'string' ? legacy.model.trim() : ''
  if (!baseUrl || !model) return settings

  const id = 'profile_legacy'
  settings.profiles.push({
    id,
    name: '原有配置',
    baseUrl,
    model,
    tier: 'economy',
    encryptedApiKey:
      typeof legacy.encryptedApiKey === 'string' && legacy.encryptedApiKey
        ? legacy.encryptedApiKey
        : undefined,
    enabledModels: []
  })
  // 旧版只有一套配置，两个任务默认都指向它
  settings.defaults.extract = id
  settings.defaults.complete = id
  return settings
}

/** 读取并写回设置文件（原子写入） */
async function writeStoredSettings(data: StoredLoreAISettings): Promise<void> {
  const filePath = getSettingsPath()
  const tempPath = `${filePath}.tmp`
  await fs.promises.writeFile(tempPath, JSON.stringify(data, null, 2), 'utf8')
  await fs.promises.rename(tempPath, filePath)
}

/** 读取磁盘设置；不存在或损坏时返回空设置，旧版结构自动迁移 */
async function readStoredSettings(): Promise<StoredLoreAISettings> {
  try {
    const raw = await fs.promises.readFile(getSettingsPath(), 'utf8')
    const data: unknown = JSON.parse(raw)
    if (isRecord(data) && data.version === 3) {
      return normalizeStoredSettings(data)
    }

    // 旧版扁平结构：迁移后立即落盘，避免每次读取都重复迁移
    const migrated = migrateLegacySettings(data)
    try {
      await writeStoredSettings(migrated)
    } catch (error) {
      // 落盘失败不影响本次读取，下次读取会再次尝试迁移
      console.error('迁移 AI 设置失败:', error)
    }
    return migrated
  } catch {
    return createDefaultSettings()
  }
}

/** 把磁盘设置转换为可返回给渲染层的安全结构（移除密钥密文） */
function toPublicSettings(stored: StoredLoreAISettings): LoreAISettings {
  return {
    version: 3,
    profiles: stored.profiles.map((profile) => ({
      id: profile.id,
      name: profile.name,
      baseUrl: profile.baseUrl,
      model: profile.model,
      presetId: profile.presetId,
      tier: profile.tier,
      hasApiKey: Boolean(profile.encryptedApiKey),
      enabledModels: [...profile.enabledModels]
    })),
    defaults: { ...stored.defaults },
    prompts: {
      extract: {
        versions: stored.prompts.extract.versions.map((version) => ({ ...version })),
        defaultId: stored.prompts.extract.defaultId
      },
      complete: {
        versions: stored.prompts.complete.versions.map((version) => ({ ...version })),
        defaultId: stored.prompts.complete.defaultId
      },
      writing: {
        versions: stored.prompts.writing.versions.map((version) => ({ ...version })),
        defaultId: stored.prompts.writing.defaultId
      }
    }
  }
}

/** 读取 AI 设置（不含密钥明文） */
export async function getLoreAISettings(): Promise<LoreAISettings> {
  return toPublicSettings(await readStoredSettings())
}

/** 应用“保存配置”：新增或更新，返回错误文本 */
function applyProfileInput(
  stored: StoredLoreAISettings,
  input: LoreAIProfileInput
): string | null {
  if (!isRecord(input)) return '配置内容无效'

  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name) return '配置名称不能为空'

  const baseUrl = normalizeBaseUrl(input.baseUrl)
  if (!baseUrl) return 'Base URL 格式不正确，仅支持 http 或 https'

  const model = typeof input.model === 'string' ? input.model.trim() : ''
  if (!model) return '模型名称不能为空'

  const existingIndex = input.id
    ? stored.profiles.findIndex((profile) => profile.id === input.id)
    : -1
  if (input.id && existingIndex < 0) return '要修改的配置不存在'

  const existing = existingIndex >= 0 ? stored.profiles[existingIndex] : undefined
  let encryptedApiKey = existing?.encryptedApiKey

  if (input.clearApiKey) {
    encryptedApiKey = undefined
  } else if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
    if (!safeStorage.isEncryptionAvailable()) {
      return '系统安全存储不可用，无法保存 API Key'
    }
    encryptedApiKey = safeStorage.encryptString(input.apiKey.trim()).toString('base64')
  }

  const profile: StoredProfile = {
    id: existing?.id ?? createId('profile'),
    name,
    baseUrl,
    model,
    presetId:
      typeof input.presetId === 'string' && input.presetId.trim()
        ? input.presetId.trim()
        : undefined,
    tier: normalizeTier(input.tier),
    encryptedApiKey,
    // 不传 enabledModels 时保持原值，避免编辑其它字段时丢失启用列表
    enabledModels:
      input.enabledModels === undefined
        ? (existing?.enabledModels ?? [])
        : normalizeEnabledModels(input.enabledModels)
  }

  if (existingIndex >= 0) {
    stored.profiles[existingIndex] = profile
  } else {
    stored.profiles.push(profile)
    // 第一套配置自动成为两个任务的默认，减少额外操作
    if (stored.defaults.extract === null && stored.defaults.complete === null) {
      stored.defaults.extract = profile.id
      stored.defaults.complete = profile.id
    }
  }

  return null
}

/** 应用“删除配置”：同时清理指向它的任务默认值 */
function applyDeleteProfile(stored: StoredLoreAISettings, profileId: string): string | null {
  const index = stored.profiles.findIndex((profile) => profile.id === profileId)
  if (index < 0) return '要删除的配置不存在'

  stored.profiles.splice(index, 1)
  const fallbackId = stored.profiles[0]?.id ?? null
  for (const task of VALID_TASKS) {
    if (stored.defaults[task] === profileId) {
      stored.defaults[task] = fallbackId
    }
  }
  return null
}

/** 应用“设置任务默认配置” */
function applySetDefaultProfile(
  stored: StoredLoreAISettings,
  task: LoreAITask,
  profileId: string | null
): string | null {
  if (!VALID_TASKS.includes(task)) return '任务类型无效'
  if (profileId !== null && !stored.profiles.some((profile) => profile.id === profileId)) {
    return '选择的配置不存在'
  }
  stored.defaults[task] = profileId
  return null
}

/** 应用“保存提示词版本”：新增或更新自定义版本 */
function applyPromptInput(
  stored: StoredLoreAISettings,
  task: LoreAITask,
  input: LoreAIPromptInput
): string | null {
  if (!VALID_TASKS.includes(task)) return '任务类型无效'
  if (!isRecord(input)) return '提示词内容无效'

  const content = typeof input.content === 'string' ? input.content.trim() : ''
  if (!content) return '提示词内容不能为空'
  if (content.length > LORE_AI_PROMPT_MAX_LENGTH) {
    return `提示词不能超过 ${LORE_AI_PROMPT_MAX_LENGTH} 字`
  }

  const taskPrompts = stored.prompts[task]
  if (input.id) {
    const version = taskPrompts.versions.find((item) => item.id === input.id)
    if (!version) return '要修改的提示词版本不存在'
    if (version.builtIn) return '内置提示词不可修改，请复制为新版本'
    version.name = typeof input.name === 'string' && input.name.trim() ? input.name.trim() : version.name
    version.content = content
    version.updatedAt = Date.now()
    return null
  }

  if (taskPrompts.versions.length >= LORE_AI_PROMPT_MAX_VERSIONS) {
    return `每个任务最多保留 ${LORE_AI_PROMPT_MAX_VERSIONS} 个提示词版本`
  }

  taskPrompts.versions.push({
    id: createId(`prompt_${task}`),
    name:
      typeof input.name === 'string' && input.name.trim()
        ? input.name.trim()
        : `版本 ${taskPrompts.versions.length + 1}`,
    content,
    builtIn: false,
    updatedAt: Date.now()
  })
  return null
}

/** 应用“删除提示词版本”：内置版本不可删除，默认版本回退内置 */
function applyDeletePrompt(
  stored: StoredLoreAISettings,
  task: LoreAITask,
  versionId: string
): string | null {
  if (!VALID_TASKS.includes(task)) return '任务类型无效'

  const taskPrompts = stored.prompts[task]
  const index = taskPrompts.versions.findIndex((version) => version.id === versionId)
  if (index < 0) return '要删除的提示词版本不存在'
  if (taskPrompts.versions[index].builtIn) return '内置提示词不可删除'

  taskPrompts.versions.splice(index, 1)
  if (taskPrompts.defaultId === versionId) {
    taskPrompts.defaultId = LORE_AI_BUILTIN_PROMPTS[task].id
  }
  return null
}

/** 应用“设为默认提示词版本” */
function applySetDefaultPrompt(
  stored: StoredLoreAISettings,
  task: LoreAITask,
  versionId: string
): string | null {
  if (!VALID_TASKS.includes(task)) return '任务类型无效'
  if (!stored.prompts[task].versions.some((version) => version.id === versionId)) {
    return '选择的提示词版本不存在'
  }
  stored.prompts[task].defaultId = versionId
  return null
}

/** 保存设置变更：统一校验后原子写盘，并返回最新设置 */
export async function updateLoreAISettings(
  mutation: LoreAISettingsMutation
): Promise<LoreAISaveSettingsResult> {
  if (!isRecord(mutation) || typeof mutation.type !== 'string') {
    return { success: false, error: '设置操作无效' }
  }

  const stored = await readStoredSettings()
  let error: string | null = null

  switch (mutation.type) {
    case 'save-profile':
      error = applyProfileInput(stored, mutation.profile)
      break
    case 'delete-profile':
      error = applyDeleteProfile(stored, mutation.profileId)
      break
    case 'set-default-profile':
      error = applySetDefaultProfile(stored, mutation.task, mutation.profileId)
      break
    case 'save-prompt':
      error = applyPromptInput(stored, mutation.task, mutation.prompt)
      break
    case 'delete-prompt':
      error = applyDeletePrompt(stored, mutation.task, mutation.versionId)
      break
    case 'set-default-prompt':
      error = applySetDefaultPrompt(stored, mutation.task, mutation.versionId)
      break
    default:
      error = '不支持的设置操作'
  }

  if (error) return { success: false, error }

  try {
    await writeStoredSettings(stored)
    return { success: true, settings: toPublicSettings(stored) }
  } catch (writeError) {
    console.error('保存 AI 设置失败:', writeError)
    return { success: false, error: '保存 AI 设置失败' }
  }
}

/** 调用 AI 时可覆盖的配置：写作面板临时选择提供商/模型时使用 */
interface AIConfigOverrides {
  profileId?: string
  model?: string
}

/** 读取任务实际使用的服务配置；密钥缺失时允许继续（本地服务通常不需要） */
async function resolveAIConfig(
  task: LoreAITask,
  overrides: AIConfigOverrides = {}
): Promise<
  | { success: true; baseUrl: string; model: string; apiKey?: string }
  | { success: false; error: string }
> {
  const stored = await readStoredSettings()
  const overrideId = typeof overrides.profileId === 'string' ? overrides.profileId.trim() : ''
  const profile = overrideId
    ? stored.profiles.find((item) => item.id === overrideId)
    : stored.profiles.find((item) => item.id === stored.defaults[task]) ?? stored.profiles[0]
  if (!profile) {
    return {
      success: false,
      error: overrideId ? '选择的 AI 配置不存在' : '请先在 AI 配置中添加一个服务'
    }
  }

  // 临时指定的模型必须已启用；配置自身的 model 始终可用
  let model = profile.model
  const requestedModel = typeof overrides.model === 'string' ? overrides.model.trim() : ''
  if (requestedModel) {
    const allowed = new Set([profile.model, ...profile.enabledModels])
    if (!allowed.has(requestedModel)) {
      return { success: false, error: '所选模型未启用，请先在配置中启用该模型' }
    }
    model = requestedModel
  }

  let apiKey: string | undefined
  if (profile.encryptedApiKey) {
    if (!safeStorage.isEncryptionAvailable()) {
      return { success: false, error: '系统安全存储不可用，无法读取 API Key' }
    }
    try {
      apiKey = safeStorage.decryptString(Buffer.from(profile.encryptedApiKey, 'base64'))
    } catch (error) {
      console.error('读取 API Key 失败:', error)
      return { success: false, error: '读取 API Key 失败，请重新配置' }
    }
  }

  return { success: true, baseUrl: profile.baseUrl, model, apiKey }
}

/** 拼接模型列表地址，兼容 baseUrl 直接填到 /chat/completions 的情况 */
function buildModelsEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '')
  if (/\/models$/i.test(trimmed)) return trimmed
  if (/\/chat\/completions$/i.test(trimmed)) {
    return `${trimmed.replace(/\/chat\/completions$/i, '')}/models`
  }
  return `${trimmed}/models`
}

/**
 * 扫描提供商提供的模型列表。
 * 表单新填的密钥优先；没有时使用已保存配置的密钥。
 */
export async function listAIModels(
  request: LoreAIModelListRequest
): Promise<LoreAIModelListResult> {
  if (!isRecord(request)) return { success: false, error: '扫描请求无效' }

  const baseUrl = normalizeBaseUrl(request.baseUrl)
  if (!baseUrl) return { success: false, error: 'Base URL 格式不正确，仅支持 http 或 https' }

  let apiKey = typeof request.apiKey === 'string' ? request.apiKey.trim() : ''
  if (!apiKey && typeof request.profileId === 'string' && request.profileId.trim()) {
    const stored = await readStoredSettings()
    const profile = stored.profiles.find((item) => item.id === request.profileId)
    if (profile?.encryptedApiKey) {
      if (!safeStorage.isEncryptionAvailable()) {
        return { success: false, error: '系统安全存储不可用，无法读取 API Key' }
      }
      try {
        apiKey = safeStorage.decryptString(Buffer.from(profile.encryptedApiKey, 'base64'))
      } catch (error) {
        console.error('读取 API Key 失败:', error)
        return { success: false, error: '读取 API Key 失败，请重新配置' }
      }
    }
  }

  const headers: Record<string, string> = {}
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)

  try {
    const response = await fetch(buildModelsEndpoint(baseUrl), {
      method: 'GET',
      headers,
      signal: controller.signal
    })
    const responseText = await response.text()
    if (!response.ok) {
      return { success: false, error: describeHttpError(response.status, responseText) }
    }

    let payload: unknown
    try {
      payload = JSON.parse(responseText)
    } catch {
      return { success: false, error: '模型列表返回的内容不是有效 JSON' }
    }

    // 兼容 OpenAI 的 data 数组以及部分服务的 models / 纯数组结构
    let rawList: unknown[] = []
    if (Array.isArray(payload)) rawList = payload
    else if (isRecord(payload)) {
      if (Array.isArray(payload.data)) rawList = payload.data
      else if (Array.isArray(payload.models)) rawList = payload.models
    }

    const seen = new Set<string>()
    const models: string[] = []
    for (const item of rawList) {
      const id = typeof item === 'string'
        ? item.trim()
        : isRecord(item) && typeof item.id === 'string'
          ? item.id.trim()
          : isRecord(item) && typeof item.name === 'string'
            ? item.name.trim()
            : ''
      if (!id || seen.has(id)) continue
      seen.add(id)
      models.push(id)
      if (models.length >= 300) break
    }

    models.sort((a, b) => a.localeCompare(b))
    return { success: true, models }
  } catch (error) {
    if ((error as Error).name === 'AbortError') {
      return { success: false, error: '扫描模型超时，请检查服务地址后重试' }
    }
    return { success: false, error: `扫描模型失败：${(error as Error).message}` }
  } finally {
    clearTimeout(timer)
  }
}

/** 读取任务当前使用的系统提示词；缺失或为空时回退内置版本 */
async function resolveSystemPrompt(task: LoreAITask): Promise<string> {
  const stored = await readStoredSettings()
  const taskPrompts = stored.prompts[task]
  const version = taskPrompts.versions.find((item) => item.id === taskPrompts.defaultId)
  return version?.content.trim() || LORE_AI_BUILTIN_PROMPTS[task].content
}

/** 拼接 OpenAI 兼容的 chat completions 地址 */
function buildChatEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '')
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed
  return `${trimmed}/chat/completions`
}

/** 从模型返回的 message.content 中取出文本，兼容分段内容 */
function extractMessageContent(message: unknown): string {
  if (!message || typeof message !== 'object') return ''
  const content = (message as { content?: unknown }).content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text
        }
        return ''
      })
      .join('')
  }
  return ''
}

/** 尽量从模型输出中解析 JSON，兼容代码块和前后说明文字 */
function parseJsonPayload(content: string): unknown {
  const cleaned = content.replace(/```json/gi, '').replace(/```/g, '').trim()

  try {
    return JSON.parse(cleaned)
  } catch {
    // 继续尝试截取对象或数组
  }

  const objectStart = cleaned.indexOf('{')
  const objectEnd = cleaned.lastIndexOf('}')
  if (objectStart >= 0 && objectEnd > objectStart) {
    try {
      return JSON.parse(cleaned.slice(objectStart, objectEnd + 1))
    } catch {
      // 继续尝试数组
    }
  }

  const arrayStart = cleaned.indexOf('[')
  const arrayEnd = cleaned.lastIndexOf(']')
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    try {
      return JSON.parse(cleaned.slice(arrayStart, arrayEnd + 1))
    } catch {
      return null
    }
  }

  return null
}

/** 把模型返回的原始对象规范化为设定候选 */
function normalizeCandidates(
  payload: unknown,
  existingNames: Set<string>
): LoreAICandidate[] {
  if (!payload) return []

  let rawList: unknown[] = []
  if (Array.isArray(payload)) {
    rawList = payload
  } else if (typeof payload === 'object') {
    const data = payload as { entities?: unknown; items?: unknown; candidates?: unknown }
    if (Array.isArray(data.entities)) rawList = data.entities
    else if (Array.isArray(data.items)) rawList = data.items
    else if (Array.isArray(data.candidates)) rawList = data.candidates
  }

  const seen = new Set<string>()
  const candidates: LoreAICandidate[] = []

  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as {
      name?: unknown
      type?: unknown
      aliases?: unknown
      summary?: unknown
      description?: unknown
    }
    const name = typeof item.name === 'string' ? item.name.trim() : ''
    if (!name) continue

    const key = name.toLowerCase()
    if (seen.has(key) || existingNames.has(key)) continue
    seen.add(key)

    const rawType = typeof item.type === 'string' ? item.type.trim() : ''
    const typeKey =
      TYPE_KEY_MAP[rawType] ??
      TYPE_KEY_MAP[rawType.toLowerCase()] ??
      ''

    candidates.push({
      name,
      typeKey,
      aliases: Array.isArray(item.aliases)
        ? item.aliases.filter((alias): alias is string => typeof alias === 'string' && !!alias.trim())
        : [],
      summary: typeof item.summary === 'string' ? item.summary : '',
      description: typeof item.description === 'string' ? item.description : ''
    })

    if (candidates.length >= 30) break
  }

  return candidates
}

/** 从错误响应中提取可读信息，供非流式与流式请求共用 */
function describeHttpError(status: number, responseText: string): string {
  let detail = responseText.slice(0, 300)
  try {
    const errorJson = JSON.parse(responseText) as {
      error?: { message?: string } | string
    }
    if (typeof errorJson.error === 'string') detail = errorJson.error
    else if (errorJson.error?.message) detail = errorJson.error.message
  } catch {
    // 保留原始响应片段
  }
  return `AI 服务返回 ${status}${detail ? `：${detail}` : ''}`
}

/**
 * 调用 OpenAI 兼容的 chat/completions。
 * task 决定使用哪套配置（章节提取 / 设定补全），本地服务不发送 Authorization。
 */
async function callChatCompletion(
  task: LoreAITask,
  systemPrompt: string,
  userPrompt: string,
  options: { temperature?: number; timeoutMs?: number } = {}
): Promise<{ success: true; content: string } | { success: false; error: string }> {
  const config = await resolveAIConfig(task)
  if (!config.success) return config

  // 写作类任务需要更自然的表达与更长的生成时间，允许调用方覆盖默认值
  const temperature = options.temperature ?? 0.2
  const timeoutMs = options.timeoutMs ?? 60000

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  // 没有密钥的配置（Ollama / LM Studio）不发送 Authorization 头
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`

  try {
    const response = await fetch(buildChatEndpoint(config.baseUrl), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model,
        temperature,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ]
      }),
      signal: controller.signal
    })

    const responseText = await response.text()
    if (!response.ok) {
      return {
        success: false,
        error: describeHttpError(response.status, responseText)
      }
    }

    let data: unknown
    try {
      data = JSON.parse(responseText)
    } catch {
      return { success: false, error: 'AI 服务返回的内容不是有效 JSON' }
    }

    const choices = (data as { choices?: Array<{ message?: unknown }> }).choices
    const content = extractMessageContent(choices?.[0]?.message)
    if (!content) {
      return { success: false, error: 'AI 服务没有返回内容' }
    }

    return { success: true, content }
  } catch (error) {
    if ((error as Error).name === 'AbortError') {
      return {
        success: false,
        error: `AI 请求超时（${Math.round(timeoutMs / 1000)} 秒），请检查服务是否可用`
      }
    }
    console.error('AI 请求失败:', error)
    return { success: false, error: `AI 请求失败：${(error as Error).message}` }
  } finally {
    clearTimeout(timer)
  }
}

/** 调用当前提取任务配置与提示词，从章节文本中提取设定候选 */
export async function extractLoreCandidates(
  request: LoreAIExtractRequest
): Promise<LoreAIExtractResult> {
  const text = request.text.trim()
  if (!text) {
    return { success: false, error: '章节内容为空，无法提取' }
  }

  const existingNames = new Set(
    (request.existingNames ?? [])
      .filter((name): name is string => typeof name === 'string' && !!name.trim())
      .map((name) => name.trim().toLowerCase())
  )

  const clippedText = text.slice(0, LORE_AI_MAX_TEXT_LENGTH)
  const existingText = [...existingNames].slice(0, 300).join('、')

  // 系统提示词由用户在设置中选择版本，未配置时使用内置版本
  const systemPrompt = await resolveSystemPrompt('extract')

  const userPrompt = [
    `已有设定名称（不要重复提取）：${existingText || '无'}`,
    '',
    '章节文本：',
    clippedText
  ].join('\n')

  const result = await callChatCompletion('extract', systemPrompt, userPrompt)
  if (!result.success) return result

  const payload = parseJsonPayload(result.content)
  if (!payload) {
    return { success: false, error: '无法解析 AI 返回的设定数据' }
  }

  return {
    success: true,
    candidates: normalizeCandidates(payload, existingNames)
  }
}

/** 归一化词条：去空格并忽略大小写，用于别名冲突过滤 */
function normalizeTerm(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** 把模型返回的补全结果裁剪为可用建议；全部为空时返回 null */
function normalizeCompletionProposal(
  payload: unknown,
  entityName: string,
  existingTerms: Set<string>
): LoreAICompleteProposal | null {
  if (!payload || typeof payload !== 'object') return null
  const data = payload as { aliases?: unknown; summary?: unknown; description?: unknown }

  const nameKey = normalizeTerm(entityName)
  const seen = new Set<string>()
  const aliases: string[] = []

  if (Array.isArray(data.aliases)) {
    for (const raw of data.aliases) {
      if (typeof raw !== 'string') continue
      const alias = raw.trim()
      const key = normalizeTerm(alias)
      // 跳过空值、自身名称、重复项以及与其它设定冲突的别名
      if (!key || key === nameKey || seen.has(key) || existingTerms.has(key)) continue
      seen.add(key)
      aliases.push(alias)
      if (aliases.length >= LORE_AI_COMPLETE_MAX_ALIASES) break
    }
  }

  const summary =
    typeof data.summary === 'string'
      ? data.summary.trim().slice(0, LORE_AI_COMPLETE_MAX_SUMMARY_LENGTH)
      : ''
  const description =
    typeof data.description === 'string'
      ? data.description.trim().slice(0, LORE_AI_COMPLETE_MAX_DESCRIPTION_LENGTH)
      : ''

  if (aliases.length === 0 && !summary && !description) return null
  return { aliases, summary, description }
}

/** AI 补全设定：使用补全任务的配置与提示词，结果由渲染层人工确认后写回 */
export async function completeLoreEntity(
  request: LoreAICompleteRequest
): Promise<LoreAICompleteResult> {
  const name = request.name.trim()
  if (!name) {
    return { success: false, error: '设定名称为空，无法补全' }
  }

  // 其它设定的名称与别名：过滤会产生写作提示冲突的别名建议
  const existingTerms = new Set(
    (request.existingTerms ?? [])
      .filter((term): term is string => typeof term === 'string')
      .map(normalizeTerm)
      .filter(Boolean)
  )

  const systemPrompt = await resolveSystemPrompt('complete')

  const userPrompt = [
    `设定名称：${name}`,
    `设定类型：${request.typeLabel || '未指定'}`,
    `现有别名：${request.aliases.filter(Boolean).join('、') || '无'}`,
    `现有简介：${request.summary.trim() || '无'}`,
    `现有详情：${request.description.trim().slice(0, 2000) || '无'}`
  ].join('\n')

  const result = await callChatCompletion('complete', systemPrompt, userPrompt)
  if (!result.success) return result

  const payload = parseJsonPayload(result.content)
  const proposal = payload
    ? normalizeCompletionProposal(payload, name, existingTerms)
    : null
  if (!proposal) {
    return { success: false, error: 'AI 没有返回可用的补全内容' }
  }

  return { success: true, proposal }
}

/** 所有合法的写作模式 */
const VALID_WRITING_MODES: AIWritingMode[] = ['free', 'continue', 'polish', 'expand', 'shorten']

/** 各模式附加给模型的约束 */
const WRITING_MODE_RULES: Record<AIWritingMode, string> = {
  free: '按用户的对话要求写作；没有额外要求时，按上下文自然续写。',
  continue: '接续光标前的内容继续写作，衔接自然，不要重复前文。',
  polish: '润色选中的文本：修正语病、让表达更顺畅，保持原意与篇幅。',
  expand: '扩写选中的文本：在不改变情节走向的前提下补充动作、环境或心理细节。',
  shorten: '缩写选中的文本：保留关键情节与信息，删减冗余描写。'
}

/** 用户留空发送时，各模式使用的默认提示词 */
const MODE_DEFAULT_PROMPTS: Record<AIWritingMode, string> = {
  free: '请根据写作背景自然续写接下来的正文。',
  continue: '请根据前文自然续写接下来的正文。',
  polish: '请润色选中的文本。',
  expand: '请扩写选中的文本。',
  shorten: '请缩写选中的文本。'
}

/** 正在进行的写作流：requestId → 取消控制器 */
const activeWritingStreams = new Map<string, AbortController>()

/** 取消指定写作流；流结束时会在 finally 中清理记录 */
export function cancelAIWritingStream(requestId: string): void {
  activeWritingStreams.get(requestId)?.abort()
}

/** 校验并裁剪聊天消息；空提示词表示按上下文续写 */
function buildWritingMessages(
  raw: unknown
): { messages: AIWritingChatMessage[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: '缺少对话内容' }

  const messages: AIWritingChatMessage[] = []
  for (const item of raw.slice(-AI_WRITING_MAX_HISTORY)) {
    if (!isRecord(item)) continue
    const role = item.role === 'assistant' ? 'assistant' : item.role === 'user' ? 'user' : null
    if (!role) continue
    const content =
      typeof item.content === 'string'
        ? item.content.slice(0, AI_WRITING_MAX_MESSAGE_LENGTH)
        : ''
    // 历史中的空助手消息没有意义，直接跳过
    if (role === 'assistant' && !content.trim()) continue
    messages.push({ role, content })
  }

  if (messages.length === 0) return { error: '缺少对话内容' }
  const last = messages[messages.length - 1]
  if (last.role !== 'user') return { error: '对话最后一条必须是用户消息' }

  return { messages }
}

/** 解析一行 SSE 数据，返回其中的增量文本 */
function parseSseDelta(line: string): string {
  const trimmed = line.trim()
  if (!trimmed.startsWith('data:')) return ''
  const data = trimmed.slice(5).trim()
  if (!data || data === '[DONE]') return ''

  try {
    const payload = JSON.parse(data) as {
      choices?: Array<{ delta?: { content?: unknown } }>
    }
    const content = payload.choices?.[0]?.delta?.content
    return typeof content === 'string' ? content : ''
  } catch {
    return ''
  }
}

/**
 * 开始一次流式写作。
 * 返回成功表示请求已受理，后续内容通过 emit 推送 delta/done/stopped/error 事件。
 */
export async function startAIWritingStream(
  request: AIWritingStreamRequest,
  emit: (event: AIWritingStreamEvent) => void
): Promise<AIWritingStreamStartResult> {
  if (!isRecord(request)) return { success: false, error: '写作请求无效' }

  const requestId = typeof request.requestId === 'string' ? request.requestId.trim() : ''
  if (!requestId) return { success: false, error: '缺少请求标识' }

  const built = buildWritingMessages(request.messages)
  if ('error' in built) return { success: false, error: built.error }

  // 上下文只保留靠近光标的部分，避免超出模型上下文
  const selection = typeof request.selection === 'string' ? request.selection.trim() : ''
  if (selection.length > AI_WRITING_MAX_SELECTION_LENGTH) {
    return {
      success: false,
      error: `选中文本不能超过 ${AI_WRITING_MAX_SELECTION_LENGTH} 字，请分段处理`
    }
  }
  const before =
    typeof request.before === 'string'
      ? request.before.slice(-AI_WRITING_MAX_CONTEXT_LENGTH)
      : ''
  const after =
    typeof request.after === 'string'
      ? request.after.slice(0, AI_WRITING_MAX_CONTEXT_LENGTH)
      : ''

  // 非法模式回退自由模式，避免旧客户端请求直接失败
  const mode =
    typeof request.mode === 'string' &&
    (VALID_WRITING_MODES as string[]).includes(request.mode)
      ? (request.mode as AIWritingMode)
      : 'free'
  if (AI_WRITING_SELECTION_MODES.includes(mode) && !selection) {
    return { success: false, error: '当前模式需要先选中正文' }
  }

  // 用户留空发送时，按模式补上默认提示词
  const lastMessage = built.messages[built.messages.length - 1]
  if (!lastMessage.content.trim()) lastMessage.content = MODE_DEFAULT_PROMPTS[mode]

  // 写作面板可临时指定提供商与模型；未指定时使用任务默认配置
  const config = await resolveAIConfig('writing', {
    profileId: typeof request.profileId === 'string' ? request.profileId : undefined,
    model: typeof request.model === 'string' ? request.model : undefined
  })
  if (!config.success) return { success: false, error: config.error }

  const systemPrompt = await resolveSystemPrompt('writing')
  const systemContent = [
    systemPrompt,
    '',
    '你将通过多轮对话协助用户写作。用户消息是写作要求；没有要求时按写作背景续写。',
    '只输出正文，不要输出解释、标题或 Markdown 代码块。',
    `当前模式：${mode}。${WRITING_MODE_RULES[mode]}`,
    '',
    '写作背景：',
    `章节：${request.chapterTitle?.trim() || '未命名章节'}`,
    '前文：',
    before || '（无）',
    '选中文本：',
    selection || '（无）',
    '后文：',
    after || '（无）'
  ].join('\n')

  // 没有密钥的配置（Ollama / LM Studio）不发送 Authorization 头
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`

  const controller = new AbortController()
  activeWritingStreams.set(requestId, controller)
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, 300000)

  // 后台读取流并推送事件；调用方立即拿到“已受理”的结果
  void (async () => {
    try {
      const response = await fetch(buildChatEndpoint(config.baseUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: config.model,
          // 写作需要更自然的表达，温度高于结构化提取
          temperature: 0.8,
          stream: true,
          messages: [{ role: 'system', content: systemContent }, ...built.messages]
        }),
        signal: controller.signal
      })

      if (!response.ok) {
        const responseText = await response.text()
        emit({ requestId, type: 'error', error: describeHttpError(response.status, responseText) })
        return
      }

      const contentType = response.headers.get('content-type') ?? ''
      // 部分服务忽略 stream 参数，退化为一次性 JSON 响应
      if (!contentType.includes('text/event-stream')) {
        const responseText = await response.text()
        let content = ''
        try {
          const data = JSON.parse(responseText) as { choices?: Array<{ message?: unknown }> }
          content = extractMessageContent(data.choices?.[0]?.message)
        } catch {
          content = ''
        }
        if (!content.trim()) {
          emit({ requestId, type: 'error', error: 'AI 服务没有返回内容' })
          return
        }
        emit({ requestId, type: 'delta', delta: content })
        emit({ requestId, type: 'done', text: content })
        return
      }

      if (!response.body) {
        emit({ requestId, type: 'error', error: 'AI 服务没有返回可读取的内容' })
        return
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let fullText = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        // SSE 以换行分隔；最后一段可能不完整，留到下一轮
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          const delta = parseSseDelta(line)
          if (delta) {
            fullText += delta
            emit({ requestId, type: 'delta', delta })
          }
        }
      }

      // 处理末尾没有换行符的最后一条数据
      const tail = parseSseDelta(buffer)
      if (tail) {
        fullText += tail
        emit({ requestId, type: 'delta', delta: tail })
      }

      if (fullText.trim()) {
        emit({ requestId, type: 'done', text: fullText })
      } else {
        emit({ requestId, type: 'error', error: 'AI 没有返回可用的写作内容' })
      }
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        if (timedOut) {
          emit({ requestId, type: 'error', error: '生成超时，请重试' })
        } else {
          emit({ requestId, type: 'stopped' })
        }
      } else {
        console.error('AI 写作失败:', error)
        emit({ requestId, type: 'error', error: `AI 请求失败：${(error as Error).message}` })
      }
    } finally {
      clearTimeout(timer)
      activeWritingStreams.delete(requestId)
    }
  })()

  return { success: true }
}
