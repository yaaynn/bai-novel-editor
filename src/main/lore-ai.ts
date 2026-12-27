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
  type LoreAIProxyInput,
  type LoreAIProxyMode,
  type LoreAIProxyResolveResult,
  type LoreAIProxyTestRequest,
  type LoreAIProxyTestResult,
  type LoreAISaveSettingsResult,
  type LoreAISettings,
  type LoreAISettingsMutation,
  type LoreAITask
} from '../utils/lore-ai'
import { normalizeProxyAddress } from '../utils/lore-ai-proxy'
import {
  aiFetch,
  configureAIProxy,
  resolveSystemProxy,
  testAIProxyConnection
} from './ai-network'
import { LORE_AI_BUILTIN_PROMPTS } from '../utils/lore-ai-prompts'
import {
  AI_WRITING_MAX_HISTORY,
  AI_WRITING_MAX_MEMORY_LENGTH,
  AI_WRITING_MAX_MESSAGE_LENGTH,
  AI_WRITING_MAX_OUTLINE_LENGTH,
  AI_WRITING_MAX_SELECTION_LENGTH,
  AI_WRITING_SELECTION_MODES,
  normalizeAIWritingContextSettings,
  type AIWritingChatMessage,
  type AIWritingMode,
  type AIWritingStreamEvent,
  type AIWritingStreamRequest,
  type AIWritingStreamStartResult,
  type AIWritingToolConfirmRequest
} from '../utils/ai-writing'
import {
  AI_WRITING_TOOL_DEFINITIONS,
  AI_WRITING_TOOL_GUIDANCE,
  buildRelationsWritingContext,
  isActionWritingTool,
  isKnownWritingTool,
  runReadOnlyWritingTool
} from './ai-writing-tools'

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

/** 磁盘上保存的代理设置（密码为 safeStorage 加密后的 base64） */
interface StoredProxySettings {
  enabled: boolean
  mode: LoreAIProxyMode
  url: string
  username: string
  encryptedPassword?: string
}

/** 当前设置文件结构（v4） */
interface StoredLoreAISettings {
  version: 4
  profiles: StoredProfile[]
  defaults: Record<LoreAITask, string | null>
  prompts: Record<LoreAITask, StoredPromptTask>
  proxy: StoredProxySettings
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

/** 创建空设置：没有配置，提示词使用内置版本，代理默认关闭 */
function createDefaultSettings(): StoredLoreAISettings {
  return {
    version: 4,
    profiles: [],
    defaults: { extract: null, complete: null, writing: null },
    prompts: {
      extract: createBuiltinPromptTask('extract'),
      complete: createBuiltinPromptTask('complete'),
      writing: createBuiltinPromptTask('writing')
    },
    proxy: {
      enabled: false,
      mode: 'system',
      url: '',
      username: '',
      encryptedPassword: undefined
    }
  }
}

/** 规范化磁盘上的代理设置，损坏字段回退默认值 */
function normalizeStoredProxy(raw: unknown): StoredProxySettings {
  if (!isRecord(raw)) {
    return { enabled: false, mode: 'system', url: '', username: '', encryptedPassword: undefined }
  }

  return {
    enabled: raw.enabled === true,
    mode: raw.mode === 'custom' ? 'custom' : 'system',
    url: typeof raw.url === 'string' ? raw.url.trim() : '',
    username: typeof raw.username === 'string' ? raw.username.trim() : '',
    encryptedPassword:
      typeof raw.encryptedPassword === 'string' && raw.encryptedPassword
        ? raw.encryptedPassword
        : undefined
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
  // v3 没有代理字段，这里统一补默认值完成 v4 迁移
  settings.proxy = normalizeStoredProxy(raw.proxy)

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
    if (isRecord(data) && (data.version === 3 || data.version === 4)) {
      const normalized = normalizeStoredSettings(data)
      // v3 → v4：补上代理字段后立即落盘，避免每次读取重复迁移
      if (data.version !== 4) {
        try {
          await writeStoredSettings(normalized)
        } catch (error) {
          console.error('迁移 AI 设置到 v4 失败:', error)
        }
      }
      return normalized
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
    version: 4,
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
    },
    proxy: {
      enabled: stored.proxy.enabled,
      mode: stored.proxy.mode,
      url: stored.proxy.url,
      username: stored.proxy.username,
      hasPassword: Boolean(stored.proxy.encryptedPassword)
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

/** 应用“保存代理”：校验地址与认证信息，密码沿用安全存储 */
function applyProxyInput(stored: StoredLoreAISettings, input: LoreAIProxyInput): string | null {
  if (!isRecord(input)) return '代理设置无效'

  const mode = input.mode === 'custom' ? 'custom' : input.mode === 'system' ? 'system' : null
  if (!mode) return '代理模式无效'

  const enabled = input.enabled === true
  let url = typeof input.url === 'string' ? input.url.trim() : ''

  if (mode === 'custom' && url) {
    const normalized = normalizeProxyAddress(url)
    if (!normalized.success) return normalized.error
    url = normalized.url
  }
  // 启用自定义代理时必须提供地址；关闭时允许保留空地址
  if (enabled && mode === 'custom' && !url) {
    return '请填写代理地址'
  }

  const username = typeof input.username === 'string' ? input.username.trim() : ''
  let encryptedPassword = stored.proxy.encryptedPassword

  if (input.clearPassword) {
    encryptedPassword = undefined
  } else if (typeof input.password === 'string' && input.password.trim()) {
    if (!safeStorage.isEncryptionAvailable()) {
      return '系统安全存储不可用，无法保存代理密码'
    }
    encryptedPassword = safeStorage.encryptString(input.password.trim()).toString('base64')
  }

  stored.proxy = { enabled, mode, url, username, encryptedPassword }
  return null
}

/** 解密代理密码；没有密码时返回空字符串 */
function decryptProxyPassword(proxy: StoredProxySettings): { success: true; password: string } | { success: false; error: string } {
  if (!proxy.encryptedPassword) return { success: true, password: '' }
  if (!safeStorage.isEncryptionAvailable()) {
    return { success: false, error: '系统安全存储不可用，无法读取代理密码' }
  }
  try {
    return {
      success: true,
      password: safeStorage.decryptString(Buffer.from(proxy.encryptedPassword, 'base64'))
    }
  } catch (error) {
    console.error('读取代理密码失败:', error)
    return { success: false, error: '读取代理密码失败，请重新配置' }
  }
}

/** 把磁盘代理设置应用到独立 AI 会话 */
async function applyStoredProxySettings(proxy: StoredProxySettings): Promise<void> {
  const decrypted = decryptProxyPassword(proxy)
  if (!decrypted.success) {
    console.error(decrypted.error)
  }

  try {
    await configureAIProxy({
      enabled: proxy.enabled,
      mode: proxy.mode,
      url: proxy.url,
      username: proxy.username,
      password: decrypted.success ? decrypted.password : ''
    })
  } catch (error) {
    console.error('应用 AI 代理失败，已回退直连:', error)
    // 配置损坏时回退直连，避免所有 AI 请求不可用
    try {
      await configureAIProxy({
        enabled: false,
        mode: 'system',
        url: '',
        username: '',
        password: ''
      })
    } catch (fallbackError) {
      console.error('回退直连失败:', fallbackError)
    }
  }
}

/** 应用启动时读取设置并初始化 AI 代理 */
export async function initializeAIProxy(): Promise<void> {
  const stored = await readStoredSettings()
  await applyStoredProxySettings(stored.proxy)
}

/** 保存设置变更：统一校验后原子写盘，并返回最新设置 */
export async function updateLoreAISettings(
  mutation: LoreAISettingsMutation
): Promise<LoreAISaveSettingsResult> {
  if (!isRecord(mutation) || typeof mutation.type !== 'string') {
    return { success: false, error: '设置操作无效' }
  }

  const stored = await readStoredSettings()
  // 各分支（含 default）都会赋值，这里无需初始值
  let error: string | null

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
    case 'save-proxy':
      error = applyProxyInput(stored, mutation.proxy)
      break
    default:
      error = '不支持的设置操作'
  }

  if (error) return { success: false, error }

  try {
    await writeStoredSettings(stored)
    // 代理变更立即生效；其它设置变更不需要重置网络会话
    if (mutation.type === 'save-proxy') {
      await applyStoredProxySettings(stored.proxy)
    }
    return { success: true, settings: toPublicSettings(stored) }
  } catch (writeError) {
    console.error('保存 AI 设置失败:', writeError)
    return { success: false, error: '保存 AI 设置失败' }
  }
}

/**
 * 测试代理连通性。
 * 表单可能尚未保存，这里复用同一套校验逻辑，但只在独立测试会话中生效。
 */
export async function testLoreAIProxy(
  request: LoreAIProxyTestRequest
): Promise<LoreAIProxyTestResult> {
  if (!isRecord(request) || !isRecord(request.proxy)) {
    return { success: false, error: '测试请求无效' }
  }

  const stored = await readStoredSettings()
  const draft: StoredLoreAISettings = { ...stored, proxy: { ...stored.proxy } }
  // 测试时强制启用，方便用户在保存前验证地址是否可用
  const error = applyProxyInput(draft, { ...request.proxy, enabled: true } as LoreAIProxyInput)
  if (error) return { success: false, error }

  const decrypted = decryptProxyPassword(draft.proxy)
  if (!decrypted.success) return { success: false, error: decrypted.error }

  return await testAIProxyConnection(
    {
      enabled: true,
      mode: draft.proxy.mode,
      url: draft.proxy.url,
      username: draft.proxy.username,
      password: decrypted.password
    },
    request.targetUrl
  )
}

/** 读取系统代理，仅返回给界面填充表单，不写入设置 */
export async function resolveLoreAIProxyFromSystem(
  targetUrl?: string
): Promise<LoreAIProxyResolveResult> {
  return await resolveSystemProxy(targetUrl)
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
    const response = await aiFetch(buildModelsEndpoint(baseUrl), {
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
    const response = await aiFetch(buildChatEndpoint(config.baseUrl), {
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

/** Agent 单次生成最多允许的工具轮次，防止死循环 */
const MAX_AGENT_ROUNDS = 6

/** Agent 循环内部的对话消息：兼容工具调用与工具结果 */
interface AgentChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: Array<{
    id: string
    type: 'function'
    function: { name: string; arguments: string }
  }>
  tool_call_id?: string
}

/** 单轮流式读取的结果 */
interface StreamRoundResult {
  text: string
  toolCalls: Array<{ id: string; name: string; arguments: string }>
}

/** 等待用户确认的动作工具：requestId::toolCallId → 唤醒函数 */
const pendingToolConfirmations = new Map<
  string,
  (result: { approved: boolean; result?: string }) => void
>()

/** 正在进行的写作流：requestId → 取消控制器 */
const activeWritingStreams = new Map<string, AbortController>()

/** 工具确认的键：同一请求内可能连续发起多个动作 */
function toolConfirmKey(requestId: string, toolCallId: string): string {
  return `${requestId}::${toolCallId}`
}

/** 渲染层回传确认结果，唤醒等待中的 Agent 循环 */
export function resolveAIWritingToolConfirm(request: AIWritingToolConfirmRequest): void {
  if (!isRecord(request)) return
  const requestId = typeof request.requestId === 'string' ? request.requestId : ''
  const toolCallId = typeof request.toolCallId === 'string' ? request.toolCallId : ''
  const key = toolConfirmKey(requestId, toolCallId)
  const resolve = pendingToolConfirmations.get(key)
  if (!resolve) return
  pendingToolConfirmations.delete(key)
  resolve({
    approved: request.approved === true,
    result: typeof request.result === 'string' ? request.result : undefined
  })
}

/** 取消指定写作流，并唤醒正在等待确认的动作工具 */
export function cancelAIWritingStream(requestId: string): void {
  activeWritingStreams.get(requestId)?.abort()
  const prefix = `${requestId}::`
  for (const [key, resolve] of pendingToolConfirmations) {
    if (!key.startsWith(prefix)) continue
    pendingToolConfirmations.delete(key)
    resolve({ approved: false, result: '用户已取消生成' })
  }
}

/** 等待用户确认动作工具；流被取消时返回 null */
function waitForToolConfirmation(
  requestId: string,
  toolCallId: string,
  signal: AbortSignal
): Promise<{ approved: boolean; result?: string } | null> {
  return new Promise((resolve) => {
    const key = toolConfirmKey(requestId, toolCallId)
    const onAbort = (): void => {
      pendingToolConfirmations.delete(key)
      resolve(null)
    }
    if (signal.aborted) {
      resolve(null)
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
    pendingToolConfirmations.set(key, (result) => {
      signal.removeEventListener('abort', onAbort)
      resolve(result)
    })
  })
}

/**
 * 校验并裁剪聊天消息；空提示词表示按上下文续写。
 * historyLimit 为 0 时只保留最后一条（本次）消息。
 */
function buildWritingMessages(
  raw: unknown,
  historyLimit: number
): { messages: AIWritingChatMessage[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: '缺少对话内容' }

  const limit = Math.min(
    AI_WRITING_MAX_HISTORY,
    Math.max(1, Math.round(historyLimit) || 1)
  )
  const messages: AIWritingChatMessage[] = []
  for (const item of raw.slice(-limit)) {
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

/** 单行 SSE 解析结果：文本增量与工具调用增量 */
interface SseChunk {
  content: string
  toolCalls: Array<{
    index: number
    id?: string
    name?: string
    argumentsDelta?: string
  }>
}

/** 解析一行 SSE 数据；非 data 行或非法 JSON 返回 null */
function parseSseChunk(line: string): SseChunk | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith('data:')) return null
  const data = trimmed.slice(5).trim()
  if (!data || data === '[DONE]') return null

  try {
    const payload = JSON.parse(data) as {
      choices?: Array<{
        delta?: {
          content?: unknown
          tool_calls?: Array<{
            index?: unknown
            id?: unknown
            function?: { name?: unknown; arguments?: unknown }
          }>
        }
      }>
    }
    const delta = payload.choices?.[0]?.delta
    const content = typeof delta?.content === 'string' ? delta.content : ''
    const toolCalls: SseChunk['toolCalls'] = []
    if (Array.isArray(delta?.tool_calls)) {
      for (let i = 0; i < delta.tool_calls.length; i++) {
        const part = delta.tool_calls[i]
        if (!part || typeof part !== 'object') continue
        const index =
          typeof part.index === 'number' && Number.isFinite(part.index) ? part.index : i
        const fn = part.function
        toolCalls.push({
          index,
          id: typeof part.id === 'string' && part.id ? part.id : undefined,
          name: typeof fn?.name === 'string' && fn.name ? fn.name : undefined,
          argumentsDelta:
            typeof fn?.arguments === 'string' && fn.arguments ? fn.arguments : undefined
        })
      }
    }
    if (!content && toolCalls.length === 0) return null
    return { content, toolCalls }
  } catch {
    return null
  }
}

/** 按 index 合并工具调用增量：名称只取首次出现，参数逐段拼接 */
function mergeToolCallDelta(
  calls: Array<{ id: string; name: string; arguments: string }>,
  part: SseChunk['toolCalls'][number]
): void {
  const target =
    calls[part.index] ?? (calls[part.index] = { id: '', name: '', arguments: '' })
  if (part.id) target.id = part.id
  if (part.name && !target.name) target.name = part.name
  if (part.argumentsDelta) target.arguments += part.argumentsDelta
}

/** 读取一轮 SSE：边推送 delta 边累积文本与工具调用 */
async function readStreamRound(
  response: Response,
  onDelta: (delta: string) => void
): Promise<StreamRoundResult> {
  if (!response.body) return { text: '', toolCalls: [] }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let text = ''
  const calls: Array<{ id: string; name: string; arguments: string }> = []

  /** 处理完整的一行，累积文本并推送增量 */
  const applyLine = (line: string): void => {
    const chunk = parseSseChunk(line)
    if (!chunk) return
    if (chunk.content) {
      text += chunk.content
      onDelta(chunk.content)
    }
    for (const part of chunk.toolCalls) mergeToolCallDelta(calls, part)
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    // SSE 以换行分隔；最后一段可能不完整，留到下一轮
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) applyLine(line)
  }
  // 处理末尾没有换行符的最后一条数据
  applyLine(buffer)

  return { text, toolCalls: calls.filter((call) => call.name) }
}

/** 解析一次性 JSON 响应（部分服务忽略 stream 参数），兼容工具调用 */
function parseNonStreamRound(responseText: string): StreamRoundResult {
  try {
    const data = JSON.parse(responseText) as {
      choices?: Array<{
        message?: {
          content?: unknown
          tool_calls?: Array<{
            id?: unknown
            function?: { name?: unknown; arguments?: unknown }
          }>
        }
      }>
    }
    const message = data.choices?.[0]?.message
    const text = extractMessageContent(message)
    const toolCalls: StreamRoundResult['toolCalls'] = []
    if (Array.isArray(message?.tool_calls)) {
      for (const item of message.tool_calls) {
        const name =
          typeof item?.function?.name === 'string' ? item.function.name.trim() : ''
        if (!name) continue
        toolCalls.push({
          id: typeof item.id === 'string' ? item.id : '',
          name,
          arguments:
            typeof item.function?.arguments === 'string' ? item.function.arguments : '{}'
        })
      }
    }
    return { text, toolCalls }
  } catch {
    return { text: '', toolCalls: [] }
  }
}

/** 判断错误是否由服务不支持工具调用导致，用于自动回退 */
function isToolsUnsupportedError(status: number, responseText: string): boolean {
  if (![400, 404, 422, 500, 501].includes(status)) return false
  return /tool|function/i.test(responseText)
}

/** 把完整工具结果压缩为卡片摘要，保留开头便于用户核对 */
function summarizeToolOutput(content: string): string {
  const compact = content.replace(/\s+/g, ' ').trim()
  return compact.length > 180 ? `${compact.slice(0, 180)}…` : compact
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

  // 非法模式回退自由模式，避免旧客户端请求直接失败
  const mode =
    typeof request.mode === 'string' &&
    (VALID_WRITING_MODES as string[]).includes(request.mode)
      ? (request.mode as AIWritingMode)
      : 'free'
  // 上下文设置统一规范化，非法值回退默认
  const context = normalizeAIWritingContextSettings(request.context)

  const built = buildWritingMessages(request.messages, context.historyLimit)
  if ('error' in built) return { success: false, error: built.error }

  // 选中文本：润色/扩写/缩写强制参考；其余模式遵循上下文设置
  const includeSelection =
    context.includeSelection || AI_WRITING_SELECTION_MODES.includes(mode)
  let selection = typeof request.selection === 'string' ? request.selection.trim() : ''
  if (!includeSelection) selection = ''

  if (selection.length > AI_WRITING_MAX_SELECTION_LENGTH) {
    return {
      success: false,
      error: `选中文本不能超过 ${AI_WRITING_MAX_SELECTION_LENGTH} 字，请分段处理`
    }
  }
  if (AI_WRITING_SELECTION_MODES.includes(mode) && !selection) {
    return { success: false, error: '当前模式需要先选中正文' }
  }

  // 工具生成模式：只使用调用方提供的系统提示，避免写作指令干扰结构化输出
  const toolPurpose = request.purpose === 'tool'

  // 上下文只保留用户设置的长度，避免超出模型上下文
  const before =
    context.beforeLength > 0 && typeof request.before === 'string'
      ? request.before.slice(-context.beforeLength)
      : ''
  const after =
    context.afterLength > 0 && typeof request.after === 'string'
      ? request.after.slice(0, context.afterLength)
      : ''

  // 生成参数：温度限制在 0-2，最大输出限制在 256-8192；非法值回退默认
  const temperature =
    typeof request.temperature === 'number' && Number.isFinite(request.temperature)
      ? Math.min(2, Math.max(0, request.temperature))
      : 0.8
  const maxTokens =
    typeof request.maxTokens === 'number' && Number.isFinite(request.maxTokens) && request.maxTokens > 0
      ? Math.min(8192, Math.max(256, Math.round(request.maxTokens)))
      : undefined

  // 用户留空发送时，按模式补上默认提示词；工具生成不使用写作默认提示
  const lastMessage = built.messages[built.messages.length - 1]
  if (!toolPurpose && !lastMessage.content.trim()) lastMessage.content = MODE_DEFAULT_PROMPTS[mode]

  // 写作面板可临时指定提供商与模型；未指定时使用任务默认配置
  const config = await resolveAIConfig('writing', {
    profileId: typeof request.profileId === 'string' ? request.profileId : undefined,
    model: typeof request.model === 'string' ? request.model : undefined
  })
  if (!config.success) return { success: false, error: config.error }

  // 调用方（例如行内续写建议）可传入自定义系统提示词；否则使用写作任务配置
  const requestSystemPrompt =
    typeof request.systemPrompt === 'string' ? request.systemPrompt.trim().slice(0, 4000) : ''
  const systemPrompt = requestSystemPrompt || (await resolveSystemPrompt('writing'))
  // 背景块按上下文设置组合，关闭的项不进入提示，减少无关 token
  const backgroundLines = ['写作背景：']
  if (context.includeChapterTitle) {
    backgroundLines.push(`章节：${request.chapterTitle?.trim() || '未命名章节'}`)
  }
  if (context.beforeLength > 0) {
    backgroundLines.push('前文：', before || '（无）')
  }
  if (includeSelection) {
    backgroundLines.push('选中文本：', selection || '（无）')
  }
  if (context.afterLength > 0) {
    backgroundLines.push('后文：', after || '（无）')
  }

  // Agent 模式需要小说目录才能读取章节；工具生成模式下始终停用
  const novelPath = typeof request.novelPath === 'string' ? request.novelPath.trim() : ''
  // 设定库位于工作区根目录；未提供时回退小说目录，兼容旧数据
  const workspacePath =
    typeof request.workspacePath === 'string' && request.workspacePath.trim()
      ? request.workspacePath.trim()
      : novelPath
  let useAgent = !toolPurpose && request.agentMode === true && Boolean(novelPath)

  // 关系图资料：开关开启时按当前章节选择版本；读取失败或为空时只提示，不影响写作
  const includeRelations = !toolPurpose && request.includeRelations === true && Boolean(novelPath)
  const relationsContext = includeRelations
    ? await buildRelationsWritingContext(
        novelPath,
        workspacePath,
        typeof request.chapterId === 'string' ? request.chapterId : undefined
      )
    : ''
  if (includeRelations && !relationsContext) {
    emit({ requestId, type: 'notice', message: '未找到可用的关系图，本次写作未携带关系资料' })
  }

  // 故事大纲：总大纲与当前卷大纲由渲染层拼好；工具生成模式不使用
  const outline = !toolPurpose && typeof request.outline === 'string'
    ? request.outline.trim().slice(0, AI_WRITING_MAX_OUTLINE_LENGTH)
    : ''

  // 长期写作偏好：限制长度后作为独立一节加入系统提示
  const memory =
    typeof request.memory === 'string'
      ? request.memory.trim().slice(0, AI_WRITING_MAX_MEMORY_LENGTH)
      : ''

  // 系统提示词：工具生成只使用调用方提示；写作模式追加写作指令与背景
  const systemContentParts = toolPurpose
    ? [systemPrompt]
    : [
        systemPrompt,
        '',
        '你将通过多轮对话协助用户写作。用户消息是写作要求；没有要求时按写作背景续写。',
        '只输出正文，不要输出解释、标题或 Markdown 代码块。',
        `当前模式：${mode}。${WRITING_MODE_RULES[mode]}`,
        '',
        ...backgroundLines
      ]
  // 关系图摘要作为独立资料块，放在写作背景之后、长期偏好之前
  if (relationsContext) systemContentParts.push('', relationsContext)
  // 故事大纲仅作背景参考，避免模型把大纲原文写进正文
  if (outline) {
    systemContentParts.push('', '【故事大纲（仅作背景参考，不要直接复述）】', outline)
  }
  if (!toolPurpose && memory) {
    systemContentParts.push('', '【作者的长期写作偏好】', memory)
  }
  if (useAgent) systemContentParts.push('', AI_WRITING_TOOL_GUIDANCE)
  const systemContent = systemContentParts.join('\n')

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

  // 后台执行 Agent 循环并推送事件；调用方立即拿到“已受理”的结果
  void (async () => {
    // Agent 内部对话：系统提示 + 用户历史，后续追加工具调用与工具结果
    const conversation: AgentChatMessage[] = [
      { role: 'system', content: systemContent },
      ...built.messages.map((message) => ({ role: message.role, content: message.content }))
    ]
    let fullText = ''

    if (request.agentMode === true && !novelPath) {
      emit({ requestId, type: 'notice', message: '未提供小说目录，Agent 工具已停用' })
    }

    try {
      for (let round = 1; round <= MAX_AGENT_ROUNDS; round++) {
        const wantsTools = useAgent
        const response = await aiFetch(buildChatEndpoint(config.baseUrl), {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: config.model,
            // 写作默认温度高于结构化提取，允许界面按需调整
            temperature,
            ...(maxTokens ? { max_tokens: maxTokens } : {}),
            stream: true,
            messages: conversation,
            ...(wantsTools
              ? { tools: AI_WRITING_TOOL_DEFINITIONS, tool_choice: 'auto' }
              : {})
          }),
          signal: controller.signal
        })

        if (!response.ok) {
          const responseText = await response.text()
          // 首轮因服务不支持工具而失败：去掉工具重试一次
          if (wantsTools && round === 1 && isToolsUnsupportedError(response.status, responseText)) {
            useAgent = false
            emit({
              requestId,
              type: 'notice',
              message: '当前服务不支持工具调用，已回退为普通对话'
            })
            continue
          }
          emit({ requestId, type: 'error', error: describeHttpError(response.status, responseText) })
          return
        }

        const contentType = response.headers.get('content-type') ?? ''
        let roundResult: StreamRoundResult
        if (!contentType.includes('text/event-stream')) {
          // 部分服务忽略 stream 参数，退化为一次性 JSON 响应
          const responseText = await response.text()
          roundResult = parseNonStreamRound(responseText)
          if (roundResult.text) emit({ requestId, type: 'delta', delta: roundResult.text })
        } else {
          roundResult = await readStreamRound(response, (delta) =>
            emit({ requestId, type: 'delta', delta })
          )
        }

        fullText += roundResult.text

        // 没有工具调用：本轮就是最终回答
        if (roundResult.toolCalls.length === 0) {
          if (!fullText.trim()) {
            // 首轮带工具却没有任何输出：按不支持工具处理，回退普通对话
            if (wantsTools && round === 1) {
              useAgent = false
              emit({
                requestId,
                type: 'notice',
                message: '模型没有返回内容，已回退为普通对话'
              })
              continue
            }
            emit({ requestId, type: 'error', error: 'AI 没有返回可用的写作内容' })
            return
          }
          emit({ requestId, type: 'done', text: fullText })
          return
        }

        // 把本轮的助手消息（含工具调用）加入对话，供下一轮使用
        const calls = roundResult.toolCalls.map((call, index) => ({
          id: call.id || `call_${round}_${index}`,
          name: call.name,
          arguments: call.arguments || '{}'
        }))
        conversation.push({
          role: 'assistant',
          content: roundResult.text || null,
          tool_calls: calls.map((call) => ({
            id: call.id,
            type: 'function' as const,
            function: { name: call.name, arguments: call.arguments }
          }))
        })

        // 顺序执行工具：只读工具直接执行，动作工具等待用户确认
        for (const call of calls) {
          if (!isKnownWritingTool(call.name)) {
            conversation.push({
              role: 'tool',
              tool_call_id: call.id,
              content: `不支持的工具：${call.name}`
            })
            continue
          }

          if (isActionWritingTool(call.name)) {
            emit({
              requestId,
              type: 'tool-confirm',
              toolCallId: call.id,
              name: call.name,
              args: call.arguments
            })
            const confirmation = await waitForToolConfirmation(
              requestId,
              call.id,
              controller.signal
            )
            // 被取消或超时：这里直接结束，避免渲染层一直停在生成中
            if (!confirmation) {
              if (timedOut) {
                emit({ requestId, type: 'error', error: '生成超时，请重试' })
              } else {
                emit({ requestId, type: 'stopped' })
              }
              return
            }
            conversation.push({
              role: 'tool',
              tool_call_id: call.id,
              content:
                confirmation.result?.trim() ||
                (confirmation.approved ? '已执行' : '用户拒绝执行')
            })
            continue
          }

          emit({
            requestId,
            type: 'tool-start',
            toolCallId: call.id,
            name: call.name,
            args: call.arguments
          })
          const toolResult = runReadOnlyWritingTool(
            call.name,
            call.arguments,
            novelPath,
            workspacePath
          )
          emit({
            requestId,
            type: 'tool-result',
            toolCallId: call.id,
            name: call.name,
            status: toolResult.status,
            summary: summarizeToolOutput(toolResult.content)
          })
          conversation.push({ role: 'tool', tool_call_id: call.id, content: toolResult.content })
        }
      }

      // 达到工具轮次上限：有正文就返回，否则提示用户缩小范围
      if (fullText.trim()) {
        emit({ requestId, type: 'done', text: `${fullText}\n\n（工具调用轮次已达上限）` })
      } else {
        emit({
          requestId,
          type: 'error',
          error: '工具调用轮次已达上限，请缩小问题范围后重试'
        })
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
      // 清理本请求残留的确认等待，避免内存泄漏
      const prefix = `${requestId}::`
      for (const key of [...pendingToolConfirmations.keys()]) {
        if (key.startsWith(prefix)) pendingToolConfirmations.delete(key)
      }
    }
  })()

  return { success: true }
}
