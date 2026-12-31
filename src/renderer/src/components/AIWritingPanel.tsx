import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { message } from './notifications'
import {
  CheckOutlined,
  CloseOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  FileTextOutlined,
  HistoryOutlined,
  PlusOutlined,
  ReloadOutlined,
  SelectOutlined,
  SettingOutlined
} from './icons'
import type { EditorBridge } from '../editor/editor-bridge'
import type { LoreAISettings } from '../../../utils/lore-ai'
import type { LoreEntity, LoreFile } from '../../../utils/lore'
import type { VolumeInfo } from '../types/novel'
import {
  AI_WRITING_DEFAULT_CONTEXT,
  AI_WRITING_DEFAULT_MAX_TOKENS,
  AI_WRITING_DEFAULT_TEMPERATURE,
  AI_WRITING_AFTER_LENGTH_OPTIONS,
  AI_WRITING_BEFORE_LENGTH_OPTIONS,
  AI_WRITING_HISTORY_OPTIONS,
  AI_WRITING_MAX_TOKENS_OPTIONS,
  AI_WRITING_TEMPERATURE_OPTIONS,
  AI_WRITING_MAX_CHAPTER_REFERENCE,
  AI_WRITING_MAX_CONTEXT_LENGTH,
  AI_WRITING_MAX_LORE_REFERENCE,
  AI_WRITING_MAX_MEMORY_LENGTH,
  AI_WRITING_MODE_LABELS,
  AI_WRITING_SELECTION_MODES,
  buildAIWritingReferenceBlock,
  normalizeAIWritingContextSettings,
  normalizeAIWritingReferences,
  type AIWritingContextSettings,
  type AIWritingMode,
  type AIWritingReference
} from '../../../utils/ai-writing'
import { LocalStorageKeys } from '../utils/LocalStorageKeys'
import { useLore } from '../providers/LoreProvider'
import { AIWritingComposer } from './AIWritingComposer'
import { AIWritingToolStep, type AIWritingToolStepData } from './AIWritingToolStep'
import { LoreAISettingsPanel } from './LoreAISettingsPanel'
import { LoreAIProfilesModal } from './LoreAIProfilesModal'

interface AIWritingPanelProps {
  /** 编辑器桥接：负责读取选区与写回结果 */
  bridge: EditorBridge
  /** 当前小说的根路径：会话按小说分别保存 */
  novelPath: string
  /** 当前章节标题，帮助模型理解场景 */
  chapterTitle: string
  /** 当前章节 id：用于选择与章节绑定的关系图版本 */
  chapterId: string
  /** 全书卷与章节：用于“引用章节” */
  chapterVolumes: VolumeInfo[]
  /** 故事大纲：全书总大纲 + 当前卷大纲；为空表示没有可用大纲 */
  outlineContext?: string
  /** 关闭右侧面板 */
  onClose: () => void
}

/** 面板内的一条聊天消息 */
interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  /** 展示内容：用户消息显示输入文本或“留空续写”说明 */
  content: string
  status: 'done' | 'streaming' | 'error' | 'stopped'
  /** 用户消息实际发送的提示词；空字符串表示留空续写 */
  prompt?: string
  /** 助手消息生成时是否存在选区，决定是否展示“替换选区” */
  hasSelection?: boolean
  /** 生成失败的原因 */
  error?: string
  /** 开始生成的时间戳，用于计算耗时 */
  startedAt?: number
  /** 生成耗时（毫秒） */
  elapsedMs?: number
  /** 输出 token 的粗略估算 */
  tokens?: number
  /** Agent 工具调用步骤 */
  steps?: AIWritingToolStepData[]
  /** 非致命提示，例如服务不支持工具调用时回退 */
  notices?: string[]
  /** 用户输入框里的原始文本，不含引用资料块；用于编辑时回显 */
  userInput?: string
  /** 本条消息附带的参考资料 */
  references?: AIWritingReference[]
}

/** 一个可持久化的写作会话 */
interface WritingSession {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: ChatMessage[]
}

/** 生成参数 */
interface GenerationSettings {
  temperature: number
  maxTokens: number
  /** 是否开启 Agent 工具调用 */
  agentMode: boolean
}

/** 快捷指令 */
interface QuickCommand {
  id: string
  label: string
  prompt: string
  mode: AIWritingMode
}

/** 自定义快捷指令（不含模式，统一使用自由模式） */
interface CustomCommand {
  id: string
  label: string
  prompt: string
}

/** 生成消息与请求的唯一 id */
function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

/** 读取本地保存的上下文设置，内容异常时回退默认值 */
function loadContextSettings(): AIWritingContextSettings {
  try {
    const raw = localStorage.getItem(LocalStorageKeys.AI_WRITING_CONTEXT)
    if (!raw) return { ...AI_WRITING_DEFAULT_CONTEXT }
    return normalizeAIWritingContextSettings(JSON.parse(raw))
  } catch {
    return { ...AI_WRITING_DEFAULT_CONTEXT }
  }
}

/** 会话存储键：按小说隔离 */
function sessionStorageKey(novelPath: string, prefix: string): string {
  return `${prefix}:${novelPath}`
}

/** 创建一个空会话 */
function createSession(): WritingSession {
  const now = Date.now()
  return { id: createId('s'), title: '新会话', createdAt: now, updatedAt: now, messages: [] }
}

/** 从本地恢复工具步骤；中断的步骤改为失败或已取消 */
function normalizeStoredSteps(raw: unknown): AIWritingToolStepData[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const steps: AIWritingToolStepData[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const value = item as Record<string, unknown>
    if (typeof value.id !== 'string' || !value.id) continue
    if (typeof value.name !== 'string' || !value.name) continue
    const rawStatus = value.status
    // 刷新后无法继续确认：待确认按已拒绝处理，执行中按失败处理
    const wasPending = rawStatus === 'pending'
    const status: AIWritingToolStepData['status'] = wasPending
      ? 'rejected'
      : rawStatus === 'running'
        ? 'error'
        : rawStatus === 'error' || rawStatus === 'rejected'
          ? rawStatus
          : 'done'
    steps.push({
      id: value.id,
      name: value.name,
      args: typeof value.args === 'string' ? value.args : '{}',
      status,
      summary: wasPending
        ? '页面已刷新，未执行'
        : typeof value.summary === 'string'
          ? value.summary
          : undefined
    })
  }
  return steps.length > 0 ? steps : undefined
}

/** 结束生成时收尾未完成的工具步骤 */
function finalizeSteps(
  steps: AIWritingToolStepData[] | undefined,
  reason: string
): AIWritingToolStepData[] | undefined {
  if (!steps || steps.length === 0) return steps
  return steps.map((step) =>
    step.status === 'pending'
      ? { ...step, status: 'rejected', summary: step.summary ?? reason }
      : step.status === 'running'
        ? { ...step, status: 'error', summary: step.summary ?? reason }
        : step
  )
}

/** 从本地恢复消息，中断的流式消息标记为已停止 */
function normalizeStoredMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return []
  const result: ChatMessage[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const value = item as Record<string, unknown>
    if (value.role !== 'user' && value.role !== 'assistant') continue
    if (typeof value.content !== 'string') continue

    const rawStatus = value.status
    const status: ChatMessage['status'] =
      value.role === 'assistant' && rawStatus === 'streaming'
        ? 'stopped'
        : rawStatus === 'error' || rawStatus === 'stopped'
          ? rawStatus
          : 'done'

    result.push({
      id: typeof value.id === 'string' && value.id ? value.id : createId(String(value.role)),
      role: value.role,
      content: value.content,
      status,
      prompt: typeof value.prompt === 'string' ? value.prompt : undefined,
      hasSelection: value.hasSelection === true,
      error: typeof value.error === 'string' ? value.error : undefined,
      startedAt: typeof value.startedAt === 'number' ? value.startedAt : undefined,
      elapsedMs: typeof value.elapsedMs === 'number' ? value.elapsedMs : undefined,
      tokens: typeof value.tokens === 'number' ? value.tokens : undefined,
      steps: normalizeStoredSteps(value.steps),
      notices: Array.isArray(value.notices)
        ? value.notices.filter((notice): notice is string => typeof notice === 'string')
        : undefined,
      userInput: typeof value.userInput === 'string' ? value.userInput : undefined,
      references:
        value.references === undefined ? undefined : normalizeAIWritingReferences(value.references)
    })
  }
  return result
}

/** 读取小说的会话列表与当前会话 */
function loadSessionData(novelPath: string): {
  sessions: WritingSession[]
  activeId: string
  messages: ChatMessage[]
} {
  let sessions: WritingSession[] = []
  try {
    const raw = localStorage.getItem(
      sessionStorageKey(novelPath, LocalStorageKeys.AI_WRITING_SESSIONS)
    )
    const parsed = raw ? JSON.parse(raw) : []
    if (Array.isArray(parsed)) {
      sessions = parsed.flatMap((item) => {
        if (!item || typeof item !== 'object') return []
        const value = item as Record<string, unknown>
        if (typeof value.id !== 'string' || !value.id) return []
        const now = Date.now()
        return [
          {
            id: value.id,
            title: typeof value.title === 'string' && value.title.trim() ? value.title : '新会话',
            createdAt: typeof value.createdAt === 'number' ? value.createdAt : now,
            updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : now,
            messages: normalizeStoredMessages(value.messages)
          }
        ]
      })
    }
  } catch {
    sessions = []
  }

  if (sessions.length === 0) {
    const session = createSession()
    return { sessions: [session], activeId: session.id, messages: [] }
  }

  sessions.sort((a, b) => b.updatedAt - a.updatedAt)
  const storedActive = localStorage.getItem(
    sessionStorageKey(novelPath, LocalStorageKeys.AI_WRITING_ACTIVE_SESSION)
  )
  const active = sessions.find((item) => item.id === storedActive) ?? sessions[0]
  return { sessions, activeId: active.id, messages: active.messages }
}

/** 读取生成参数，非法值回退默认 */
function loadGenerationSettings(): GenerationSettings {
  try {
    const raw = localStorage.getItem(LocalStorageKeys.AI_WRITING_GENERATION)
    if (!raw) {
      return {
        temperature: AI_WRITING_DEFAULT_TEMPERATURE,
        maxTokens: AI_WRITING_DEFAULT_MAX_TOKENS,
        agentMode: false
      }
    }
    const parsed = JSON.parse(raw) as Partial<GenerationSettings>
    const temperature =
      typeof parsed.temperature === 'number' && Number.isFinite(parsed.temperature)
        ? Math.min(2, Math.max(0, parsed.temperature))
        : AI_WRITING_DEFAULT_TEMPERATURE
    const maxTokens =
      typeof parsed.maxTokens === 'number' &&
      Number.isFinite(parsed.maxTokens) &&
      parsed.maxTokens > 0
        ? Math.min(8192, Math.max(256, Math.round(parsed.maxTokens)))
        : AI_WRITING_DEFAULT_MAX_TOKENS
    return { temperature, maxTokens, agentMode: parsed.agentMode === true }
  } catch {
    return {
      temperature: AI_WRITING_DEFAULT_TEMPERATURE,
      maxTokens: AI_WRITING_DEFAULT_MAX_TOKENS,
      agentMode: false
    }
  }
}

/** 读取自定义快捷指令 */
function loadCustomCommands(): CustomCommand[] {
  try {
    const raw = localStorage.getItem(LocalStorageKeys.AI_WRITING_CUSTOM_COMMANDS)
    const parsed = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []
    return parsed
      .flatMap((item) => {
        if (!item || typeof item !== 'object') return []
        const value = item as Record<string, unknown>
        if (typeof value.label !== 'string' || typeof value.prompt !== 'string') return []
        if (!value.label.trim() || !value.prompt.trim()) return []
        return [
          {
            id: typeof value.id === 'string' && value.id ? value.id : createId('c'),
            label: value.label.trim().slice(0, 12),
            prompt: value.prompt.trim()
          }
        ]
      })
      .slice(0, 10)
  } catch {
    return []
  }
}

/** 读取长期写作偏好 */
function loadMemory(): string {
  try {
    return (localStorage.getItem(LocalStorageKeys.AI_WRITING_MEMORY) ?? '').slice(
      0,
      AI_WRITING_MAX_MEMORY_LENGTH
    )
  } catch {
    return ''
  }
}

/** 把设定条目拼成引用正文：名称、别名、简介与详情 */
function buildLoreReference(entity: LoreEntity, typeLabel: string): AIWritingReference {
  const lines = [`${entity.name}（${typeLabel}）`]
  if (entity.aliases?.length) lines.push(`别名：${entity.aliases.join('、')}`)
  if (entity.summary?.trim()) lines.push(`简介：${entity.summary.trim()}`)
  if (entity.description?.trim()) lines.push(`详情：${entity.description.trim()}`)
  return {
    id: `lore_${entity.id}`,
    type: 'lore',
    label: `设定 · ${entity.name}`,
    content: lines.join('\n').slice(0, AI_WRITING_MAX_LORE_REFERENCE)
  }
}

/**
 * 取输入末尾正在输入的 @ 关键词。
 * 只在末尾输入时启用，避免在中间编辑时错误替换文本。
 */
function extractMentionQuery(text: string): string | null {
  const match = /(?:^|\s)@([^\s@]*)$/.exec(text)
  return match ? match[1] : null
}

/** 从设定库筛出名称或别名匹配关键词的条目，最多 8 条 */
function matchLoreEntities(lore: LoreFile, query: string): LoreEntity[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  return lore.entities
    .filter((entity) =>
      [entity.name, ...(entity.aliases ?? [])].some((name) => name.toLowerCase().includes(needle))
    )
    .slice(0, 8)
}

/** 扫描输入中的 @名称，返回命中的设定；名称与别名都参与匹配 */
function resolveMentionedEntities(text: string, candidates: LoreEntity[]): LoreEntity[] {
  return candidates.filter((entity) =>
    [entity.name, ...(entity.aliases ?? [])]
      .filter(Boolean)
      .some((name) => text.includes(`@${name}`))
  )
}

/** 合并引用并按 id 去重，保持原有顺序 */
function mergeReferences(
  base: AIWritingReference[],
  extra: AIWritingReference[]
): AIWritingReference[] {
  const seen = new Set(base.map((item) => item.id))
  const result = [...base]
  for (const item of extra) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    result.push(item)
  }
  return result
}

/** 粗略估算 token：中文按字，英文按词 */
function estimateTokens(text: string): number {
  const chinese = (text.match(/[\u4e00-\u9fa5]/g) || []).length
  const rest = text.replace(/[\u4e00-\u9fa5]/g, ' ').trim()
  const words = rest ? rest.split(/\s+/).length : 0
  return Math.ceil(chinese + words * 1.3)
}

/** 用首条用户消息生成会话标题 */
function deriveSessionTitle(messages: ChatMessage[]): string {
  const first = messages.find((item) => item.role === 'user')
  if (!first) return '新会话'
  const text = first.content.replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, 16) : '新会话'
}

/** 内置快捷指令 */
const BUILTIN_COMMANDS: QuickCommand[] = [
  {
    id: 'continue',
    label: '续写',
    prompt: '请根据当前上下文自然续写接下来的正文。',
    mode: 'continue'
  },
  {
    id: 'polish',
    label: '润色',
    prompt: '请润色选中的文本，保持原意并改善节奏与表达。',
    mode: 'polish'
  },
  {
    id: 'lore',
    label: '查设定',
    prompt: '请检查本章出现的设定与设定库是否一致，并列出需要补充或修改的条目。',
    mode: 'free'
  },
  {
    id: 'outline',
    label: '列大纲',
    prompt: '请根据当前章节与上下文，列出后续三章的剧情大纲。',
    mode: 'free'
  },
  {
    id: 'conflict',
    label: '找矛盾',
    prompt: '请检查本章与前文、设定库之间是否存在矛盾，并给出修改建议。',
    mode: 'free'
  }
]

/**
 * AI 写作面板：停靠在编辑器右侧的聊天窗。
 * 支持流式回复、多轮对话、停止生成，以及把回复插入或替换到正文。
 */
export const AIWritingPanel = ({
  bridge,
  novelPath,
  chapterTitle,
  chapterId,
  chapterVolumes,
  outlineContext,
  onClose
}: AIWritingPanelProps): JSX.Element => {
  // 设定库由工作区共享，@ 设定与引用设定都直接使用实时数据
  const { lore, workspacePath } = useLore()
  // AI 服务设置由共用面板加载与保存
  const [settings, setSettings] = useState<LoreAISettings | null>(null)
  // 服务配置默认折叠，只展示当前配置摘要
  const [settingsExpanded, setSettingsExpanded] = useState(false)
  // 直接打开 AI 配置弹窗的入口：在写作面板内就地管理供应商、密钥与模型
  const [profilesOpen, setProfilesOpen] = useState(false)

  // 首次挂载时加载会话；面板随章节挂载，但会话按小说持久化
  const initialSessionRef = useRef<ReturnType<typeof loadSessionData> | null>(null)
  if (!initialSessionRef.current) initialSessionRef.current = loadSessionData(novelPath)
  const [sessions, setSessions] = useState<WritingSession[]>(initialSessionRef.current.sessions)
  const [activeSessionId, setActiveSessionId] = useState<string>(initialSessionRef.current.activeId)
  const [sessionsOpen, setSessionsOpen] = useState(false)
  // 会话重命名
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')

  // 会话消息与输入框
  const [messages, setMessages] = useState<ChatMessage[]>(initialSessionRef.current.messages)
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  // 用户消息的内联编辑
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')
  // 自定义快捷指令的保存表单
  const [commandPopoverOpen, setCommandPopoverOpen] = useState(false)
  const [commandLabel, setCommandLabel] = useState('')
  const [commandPrompt, setCommandPrompt] = useState('')
  const [customCommands, setCustomCommands] = useState<CustomCommand[]>(loadCustomCommands)
  // 生成参数：温度与最大输出
  const [generation, setGeneration] = useState<GenerationSettings>(loadGenerationSettings)
  // 是否在写作时携带关系图资料：按小说分别记忆，默认关闭
  const [useRelations, setUseRelations] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem(`${LocalStorageKeys.AI_WRITING_RELATIONS_ENABLED}:${novelPath}`) ===
        '1'
      )
    } catch {
      return false
    }
  })
  // 是否在写作时携带故事大纲：按小说记忆，默认开启
  const [useOutline, setUseOutline] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(
        `${LocalStorageKeys.AI_WRITING_OUTLINE_ENABLED}:${novelPath}`
      )
      return saved === null ? true : saved === '1'
    } catch {
      return true
    }
  })
  // 当前小说/当前卷是否存在可用大纲
  const hasOutline = Boolean(outlineContext?.trim())
  // 输入框下方的快捷设置：写作模式、提供商与模型
  const [mode, setMode] = useState<AIWritingMode>('free')
  // 最近的提供商/模型选择会持久化，配置失效时自动回退
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(() =>
    localStorage.getItem(LocalStorageKeys.AI_WRITING_PROFILE_ID)
  )
  const [selectedModel, setSelectedModel] = useState<string | null>(() =>
    localStorage.getItem(LocalStorageKeys.AI_WRITING_MODEL)
  )
  const [servicePopoverOpen, setServicePopoverOpen] = useState(false)
  // 面板打开时记录的选区长度，用于输入区提示
  const [selectionLength, setSelectionLength] = useState(0)
  // 上下文设置：默认折叠，修改后立即持久化
  const [context, setContext] = useState<AIWritingContextSettings>(loadContextSettings)

  // 本条待发送消息的引用资料与 @ 设定建议
  const [references, setReferences] = useState<AIWritingReference[]>([])
  const [chapterPopoverOpen, setChapterPopoverOpen] = useState(false)
  // 长期写作偏好：随请求发送，可手动编辑
  const [memory, setMemory] = useState<string>(loadMemory)
  const [memoryOpen, setMemoryOpen] = useState(false)
  const [memoryText, setMemoryText] = useState('')

  // 事件回调需要读取最新消息，使用 ref 同步
  const messagesRef = useRef<ChatMessage[]>(initialSessionRef.current.messages)
  // 卸载时用于同步刷新会话缓存
  const sessionsRef = useRef<WritingSession[]>(sessions)
  sessionsRef.current = sessions
  const activeRequestIdRef = useRef<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  // 用户是否停留在消息底部：只有停留时才自动滚动
  const stickToBottomRef = useRef(true)

  // 输入末尾的 @ 关键词；为空时不展示建议
  const mentionQuery = extractMentionQuery(input)
  // 设定类型标签：引用与建议里显示中文类型
  const loreTypeLabels = useMemo(() => {
    const map = new Map<string, string>()
    for (const type of lore.types ?? []) map.set(type.key, type.label || type.key)
    return map
  }, [lore.types])
  // 匹配当前 @ 关键词的设定条目
  const mentionCandidates = useMemo(
    () => (mentionQuery === null ? [] : matchLoreEntities(lore, mentionQuery)),
    [mentionQuery, lore]
  )

  // 快捷选择优先；选择失效时回退到写作任务的默认配置
  const activeProfile = settings
    ? (settings.profiles.find((profile) => profile.id === selectedProfileId) ??
      settings.profiles.find((profile) => profile.id === settings.defaults.writing) ??
      settings.profiles[0])
    : undefined
  // 可选模型：配置自身的模型始终在列表中，其余来自扫描后启用的模型
  const modelOptions = activeProfile
    ? Array.from(new Set([activeProfile.model, ...activeProfile.enabledModels].filter(Boolean)))
    : []
  const activeModel =
    selectedModel && modelOptions.includes(selectedModel)
      ? selectedModel
      : (activeProfile?.model ?? '')
  const configured = Boolean(activeProfile && activeModel)

  const handleProfileSelect = (profileId: string): void => {
    const profile = settings?.profiles.find((item) => item.id === profileId)
    if (!profile) return
    setSelectedProfileId(profile.id)
    setSelectedModel(profile.model)
    localStorage.setItem(LocalStorageKeys.AI_WRITING_PROFILE_ID, profile.id)
    localStorage.setItem(LocalStorageKeys.AI_WRITING_MODEL, profile.model)
  }

  const handleModelSelect = (model: string): void => {
    setSelectedModel(model)
    localStorage.setItem(LocalStorageKeys.AI_WRITING_MODEL, model)
  }

  const updateContext = (patch: Partial<AIWritingContextSettings>): void => {
    setContext((prev) => {
      const next = normalizeAIWritingContextSettings({ ...prev, ...patch })
      localStorage.setItem(LocalStorageKeys.AI_WRITING_CONTEXT, JSON.stringify(next))
      return next
    })
  }

  const resetContext = (): void => {
    const next = { ...AI_WRITING_DEFAULT_CONTEXT }
    setContext(next)
    localStorage.setItem(LocalStorageKeys.AI_WRITING_CONTEXT, JSON.stringify(next))
  }

  /** 更新生成参数并持久化 */
  const updateGeneration = (patch: Partial<GenerationSettings>): void => {
    setGeneration((prev) => {
      const next: GenerationSettings = {
        temperature:
          typeof patch.temperature === 'number'
            ? Math.min(2, Math.max(0, patch.temperature))
            : prev.temperature,
        maxTokens:
          typeof patch.maxTokens === 'number' && patch.maxTokens > 0
            ? Math.min(8192, Math.max(256, Math.round(patch.maxTokens)))
            : prev.maxTokens,
        agentMode: typeof patch.agentMode === 'boolean' ? patch.agentMode : prev.agentMode
      }
      localStorage.setItem(LocalStorageKeys.AI_WRITING_GENERATION, JSON.stringify(next))
      return next
    })
  }

  /** 切换“使用关系图”并按小说记住选择 */
  const updateUseRelations = (checked: boolean): void => {
    setUseRelations(checked)
    try {
      localStorage.setItem(
        `${LocalStorageKeys.AI_WRITING_RELATIONS_ENABLED}:${novelPath}`,
        checked ? '1' : '0'
      )
    } catch {
      // 本地存储不可用时仅影响记忆，不影响本次请求
    }
  }

  /** 切换“使用大纲”并按小说记住选择 */
  const updateUseOutline = (checked: boolean): void => {
    setUseOutline(checked)
    try {
      localStorage.setItem(
        `${LocalStorageKeys.AI_WRITING_OUTLINE_ENABLED}:${novelPath}`,
        checked ? '1' : '0'
      )
    } catch {
      // 本地存储不可用时仅影响记忆，不影响本次请求
    }
  }

  /** 保存自定义快捷指令列表 */
  const persistCustomCommands = (list: CustomCommand[]): void => {
    setCustomCommands(list)
    localStorage.setItem(
      LocalStorageKeys.AI_WRITING_CUSTOM_COMMANDS,
      JSON.stringify(list.slice(0, 10))
    )
  }

  /** 点击快捷指令：填入提示词并切换对应模式 */
  const applyQuickCommand = (command: { prompt: string; mode?: AIWritingMode }): void => {
    setInput(command.prompt)
    if (command.mode) setMode(command.mode)
  }

  /** 保存当前输入为自定义快捷指令 */
  const handleSaveCustomCommand = (): void => {
    const label = commandLabel.trim()
    const prompt = commandPrompt.trim() || input.trim()
    if (!label || !prompt) {
      message.warning('请填写指令名称与提示词')
      return
    }
    const next: CustomCommand[] = [
      ...customCommands,
      { id: createId('cmd'), label: label.slice(0, 12), prompt }
    ].slice(0, 10)
    persistCustomCommands(next)
    setCommandPopoverOpen(false)
    setCommandLabel('')
    setCommandPrompt('')
    message.success('已保存快捷指令')
  }

  /** 删除自定义快捷指令 */
  const handleDeleteCustomCommand = (id: string): void => {
    persistCustomCommands(customCommands.filter((item) => item.id !== id))
  }

  /** 同步更新消息列表与 ref，保证事件回调读到最新状态 */
  const updateMessages = (updater: (prev: ChatMessage[]) => ChatMessage[]): void => {
    setMessages((prev) => {
      const next = updater(prev)
      messagesRef.current = next
      return next
    })
  }

  /** 刷新输入区展示的选区字数 */
  const refreshSelectionLength = (): void => {
    const snapshot = bridge.getSelectionSnapshot(0)
    setSelectionLength(snapshot?.selectionText.length ?? 0)
  }

  // 面板挂载时读取一次选区
  useEffect(() => {
    refreshSelectionLength()
  }, [bridge])

  // 消息变化时同步到当前会话；首条用户消息自动生成会话标题
  useEffect(() => {
    if (!activeSessionId) return
    setSessions((prev) => {
      const index = prev.findIndex((item) => item.id === activeSessionId)
      if (index < 0) return prev
      const target = prev[index]
      if (target.messages === messages) return prev
      const title =
        target.title === '新会话' && messages.length > 0
          ? deriveSessionTitle(messages)
          : target.title
      const next = [...prev]
      next[index] = { ...target, messages, title, updatedAt: Date.now() }
      return next
    })
  }, [messages, activeSessionId])

  // 会话列表防抖持久化，避免流式生成时频繁写入 localStorage
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const payload = sessions.slice(0, 20).map((session) => ({
          ...session,
          messages: session.messages.slice(-200)
        }))
        localStorage.setItem(
          sessionStorageKey(novelPath, LocalStorageKeys.AI_WRITING_SESSIONS),
          JSON.stringify(payload)
        )
      } catch {
        // 存储空间不足时忽略，内存中的会话仍然可用
      }
    }, 400)
    return () => window.clearTimeout(timer)
  }, [sessions, novelPath])

  // 记住当前会话，重新打开面板或切换章节时恢复
  useEffect(() => {
    localStorage.setItem(
      sessionStorageKey(novelPath, LocalStorageKeys.AI_WRITING_ACTIVE_SESSION),
      activeSessionId
    )
  }, [novelPath, activeSessionId])

  // 面板卸载时停止生成并立即刷新会话缓存，避免防抖窗口内丢失
  useEffect(() => {
    return () => {
      const requestId = activeRequestIdRef.current
      if (requestId) void window.api.cancelWritingStream(requestId)
      try {
        const payload = sessionsRef.current.slice(0, 20).map((session) => ({
          ...session,
          messages: session.messages.slice(-200)
        }))
        localStorage.setItem(
          sessionStorageKey(novelPath, LocalStorageKeys.AI_WRITING_SESSIONS),
          JSON.stringify(payload)
        )
      } catch {
        // 存储失败时忽略
      }
    }
  }, [novelPath])

  // 订阅主进程推送的流事件：只处理当前请求，避免旧请求串入
  useEffect(() => {
    const unsubscribe = window.api.onWritingStreamEvent((event) => {
      if (event.requestId !== activeRequestIdRef.current) return

      if (event.type === 'delta') {
        updateMessages((prev) =>
          prev.map((item) =>
            item.id === event.requestId ? { ...item, content: item.content + event.delta } : item
          )
        )
        return
      }

      if (event.type === 'notice') {
        updateMessages((prev) =>
          prev.map((item) =>
            item.id === event.requestId
              ? { ...item, notices: [...(item.notices ?? []), event.message] }
              : item
          )
        )
        return
      }

      if (event.type === 'tool-start') {
        updateMessages((prev) =>
          prev.map((item) =>
            item.id === event.requestId
              ? {
                  ...item,
                  steps: [
                    ...(item.steps ?? []),
                    {
                      id: event.toolCallId,
                      name: event.name,
                      args: event.args,
                      status: 'running' as const
                    }
                  ]
                }
              : item
          )
        )
        return
      }

      if (event.type === 'tool-result') {
        updateMessages((prev) =>
          prev.map((item) =>
            item.id === event.requestId
              ? {
                  ...item,
                  steps: (item.steps ?? []).map((step) =>
                    step.id === event.toolCallId
                      ? { ...step, status: event.status, summary: event.summary }
                      : step
                  )
                }
              : item
          )
        )
        return
      }

      if (event.type === 'tool-confirm') {
        updateMessages((prev) =>
          prev.map((item) =>
            item.id === event.requestId
              ? {
                  ...item,
                  steps: [
                    ...(item.steps ?? []),
                    {
                      id: event.toolCallId,
                      name: event.name,
                      args: event.args,
                      status: 'pending' as const
                    }
                  ]
                }
              : item
          )
        )
        return
      }

      if (event.type === 'done') {
        updateMessages((prev) =>
          prev.map((item) =>
            item.id === event.requestId
              ? {
                  ...item,
                  content: event.text,
                  status: 'done',
                  elapsedMs: item.startedAt ? Date.now() - item.startedAt : undefined,
                  tokens: estimateTokens(event.text),
                  steps: finalizeSteps(item.steps, '未执行')
                }
              : item
          )
        )
      } else if (event.type === 'stopped') {
        updateMessages((prev) =>
          prev.map((item) =>
            item.id === event.requestId
              ? {
                  ...item,
                  status: 'stopped',
                  elapsedMs: item.startedAt ? Date.now() - item.startedAt : undefined,
                  tokens: estimateTokens(item.content),
                  steps: finalizeSteps(item.steps, '已取消')
                }
              : item
          )
        )
      } else {
        updateMessages((prev) =>
          prev.map((item) =>
            item.id === event.requestId
              ? {
                  ...item,
                  status: 'error',
                  error: event.error,
                  elapsedMs: item.startedAt ? Date.now() - item.startedAt : undefined,
                  steps: finalizeSteps(item.steps, '已中断')
                }
              : item
          )
        )
      }

      activeRequestIdRef.current = null
      setStreaming(false)
    })

    return unsubscribe
  }, [])

  // 新消息或流式增量到达时，若用户停留在底部则自动滚动
  useEffect(() => {
    if (!stickToBottomRef.current) return
    const container = scrollRef.current
    if (container) container.scrollTop = container.scrollHeight
  }, [messages])

  /**
   * 发起一次生成：
   * history 是本次用户消息之前的会话，prompt 为空表示按上下文续写。
   * userInput 与 attachedReferences 只用于消息持久化与后续编辑。
   */
  const runGeneration = async (
    history: ChatMessage[],
    prompt: string,
    displayContent: string,
    userInput?: string,
    attachedReferences?: AIWritingReference[]
  ): Promise<void> => {
    if (streaming) return
    if (!configured) {
      message.warning('请先在 AI 配置中添加一个服务')
      return
    }

    // 取最大范围快照，再按上下文设置裁剪；避免设置大于默认时拿不到足够正文
    const snapshot = bridge.getSelectionSnapshot(AI_WRITING_MAX_CONTEXT_LENGTH)
    if (!snapshot) {
      message.warning('正文编辑器尚未就绪，请稍后再试')
      return
    }
    // 润色/扩写/缩写必须基于选中文本
    if (AI_WRITING_SELECTION_MODES.includes(mode) && !snapshot.hasSelection) {
      message.warning('当前模式需要先在正文中选中文本')
      return
    }

    const userMessage: ChatMessage = {
      id: createId('u'),
      role: 'user',
      content: displayContent,
      status: 'done',
      prompt,
      userInput,
      references: attachedReferences
    }
    const requestId = createId('w')
    const assistantMessage: ChatMessage = {
      id: requestId,
      role: 'assistant',
      content: '',
      status: 'streaming',
      hasSelection: snapshot.hasSelection,
      startedAt: Date.now()
    }

    const next = [...history, userMessage, assistantMessage]
    messagesRef.current = next
    setMessages(next)
    setStreaming(true)
    activeRequestIdRef.current = requestId
    stickToBottomRef.current = true
    setSelectionLength(snapshot.selectionText.length)

    // 发送给主进程的对话：用户消息使用真实提示词，过滤空的助手消息
    const allApiMessages = [...history, userMessage]
      .map((item) => ({
        role: item.role,
        content: item.role === 'user' ? (item.prompt ?? '') : item.content
      }))
      .filter((item, index, list) =>
        item.role === 'assistant'
          ? Boolean(item.content.trim())
          : Boolean(item.content.trim()) || index === list.length - 1
      )
    // 按设置裁剪历史；0 表示只发送本次消息
    const messageLimit = context.historyLimit === 0 ? 1 : context.historyLimit
    const apiMessages = allApiMessages.slice(-messageLimit)
    // 裁剪后若以助手消息开头，去掉它，保证对话从用户消息开始
    while (apiMessages.length > 1 && apiMessages[0].role === 'assistant') {
      apiMessages.shift()
    }

    // 选择类模式强制参考选区，其余模式遵循上下文设置
    const includeSelection = context.includeSelection || selectionForced

    try {
      const result = await window.api.startWritingStream({
        requestId,
        messages: apiMessages,
        selection: includeSelection ? snapshot.selectionText : '',
        before: context.beforeLength > 0 ? snapshot.before.slice(-context.beforeLength) : '',
        after: context.afterLength > 0 ? snapshot.after.slice(0, context.afterLength) : '',
        chapterTitle: context.includeChapterTitle ? chapterTitle : undefined,
        mode,
        profileId: activeProfile?.id,
        model: activeModel,
        context,
        temperature: generation.temperature,
        maxTokens: generation.maxTokens,
        // Agent 模式允许模型读取章节/设定并在确认后写入正文
        agentMode: generation.agentMode,
        novelPath,
        // 设定库位于工作区根目录，供 Agent 查询设定使用
        workspacePath,
        // 长期写作偏好随每次请求发送
        memory: memory || undefined,
        // 故事大纲：开关开启且内容非空时，由主进程加入系统提示
        outline: useOutline && hasOutline ? outlineContext : undefined,
        // 关系图开关与当前章节：主进程据此选择版本并生成摘要
        includeRelations: useRelations,
        chapterId
      })
      if (!result.success) {
        updateMessages((prev) =>
          prev.map((item) =>
            item.id === requestId
              ? { ...item, status: 'error', error: result.error || 'AI 写作失败' }
              : item
          )
        )
        activeRequestIdRef.current = null
        setStreaming(false)
      }
    } catch (error) {
      updateMessages((prev) =>
        prev.map((item) =>
          item.id === requestId
            ? {
                ...item,
                status: 'error',
                error: error instanceof Error ? error.message : 'AI 写作失败'
              }
            : item
        )
      )
      activeRequestIdRef.current = null
      setStreaming(false)
    }
  }

  /** 发送输入框内容；内容为空时按上下文续写 */
  const handleSend = (): void => {
    if (streaming) return
    const raw = input.trim()
    // 输入里的 @名称 自动转成设定引用
    const mentioned = resolveMentionedEntities(raw, lore.entities).map((entity) =>
      buildLoreReference(entity, loreTypeLabels.get(entity.type) ?? entity.type ?? '未分类')
    )
    const merged = mergeReferences(references, mentioned)
    const block = buildAIWritingReferenceBlock(merged)
    // 引用资料作为独立块附在提示词末尾，便于模型区分要求与资料
    const prompt = block ? `${raw}\n\n${block}` : raw
    // 保留有内容的助手消息；失败消息不进入上下文
    const history = messagesRef.current.filter(
      (item) => item.role === 'user' || (item.content.trim() && item.status !== 'error')
    )
    void runGeneration(
      history,
      prompt,
      raw || '（未填写提示词，按上下文续写）',
      raw,
      merged.length > 0 ? merged : undefined
    )
    setInput('')
    setReferences([])
  }

  /** 停止当前生成 */
  const handleStop = (): void => {
    const requestId = activeRequestIdRef.current
    if (requestId) void window.api.cancelWritingStream(requestId)
  }

  /** 停止当前流并同步会话中的消息状态 */
  const stopActiveStream = (): void => {
    const requestId = activeRequestIdRef.current
    if (requestId) {
      void window.api.cancelWritingStream(requestId)
      setSessions((prev) =>
        prev.map((session) =>
          session.id === activeSessionId
            ? {
                ...session,
                messages: session.messages.map((item) =>
                  item.id === requestId ? { ...item, status: 'stopped' } : item
                )
              }
            : session
        )
      )
    }
    activeRequestIdRef.current = null
    setStreaming(false)
  }

  /** 新建会话：保留旧会话，切换到新的空会话 */
  const handleNewSession = (): void => {
    stopActiveStream()
    const session = createSession()
    setSessions((prev) => [session, ...prev])
    setActiveSessionId(session.id)
    messagesRef.current = []
    setMessages([])
    setInput('')
    setEditingMessageId(null)
    setReferences([])
    setSessionsOpen(false)
  }

  /** 切换会话：先停止生成，再载入目标会话消息 */
  const handleSwitchSession = (sessionId: string): void => {
    if (sessionId === activeSessionId) {
      setSessionsOpen(false)
      return
    }
    const target = sessions.find((item) => item.id === sessionId)
    if (!target) return
    stopActiveStream()
    setActiveSessionId(sessionId)
    messagesRef.current = target.messages
    setMessages(target.messages)
    setInput('')
    setEditingMessageId(null)
    setReferences([])
    setSessionsOpen(false)
  }

  /** 删除会话；删除当前会话时自动切换到剩余会话 */
  const handleDeleteSession = (sessionId: string): void => {
    if (sessionId === activeSessionId) stopActiveStream()
    const remaining = sessions.filter((item) => item.id !== sessionId)
    if (remaining.length === 0) {
      const session = createSession()
      setSessions([session])
      setActiveSessionId(session.id)
      messagesRef.current = []
      setMessages([])
      setInput('')
      return
    }
    setSessions(remaining)
    if (sessionId === activeSessionId) {
      const next = remaining[0]
      setActiveSessionId(next.id)
      messagesRef.current = next.messages
      setMessages(next.messages)
      setInput('')
    }
  }

  /** 进入会话重命名状态 */
  const startRenameSession = (session: WritingSession): void => {
    setRenamingSessionId(session.id)
    setRenameValue(session.title)
  }

  /** 提交会话重命名 */
  const commitRenameSession = (): void => {
    const title = renameValue.trim()
    if (renamingSessionId && title) {
      setSessions((prev) =>
        prev.map((item) => (item.id === renamingSessionId ? { ...item, title } : item))
      )
    }
    setRenamingSessionId(null)
    setRenameValue('')
  }

  /** 开始编辑用户消息 */
  const startEditUserMessage = (item: ChatMessage): void => {
    if (streaming) return
    setEditingMessageId(item.id)
    // 只回显用户输入的原文，不展示引用资料块
    setEditingText(item.userInput ?? item.prompt ?? item.content)
  }

  /** 取消编辑用户消息 */
  const cancelEditUserMessage = (): void => {
    setEditingMessageId(null)
    setEditingText('')
  }

  /** 保存编辑并从该消息重新生成 */
  const submitEditUserMessage = (): void => {
    if (!editingMessageId || streaming) return
    const text = editingText.trim()
    if (!text) {
      message.warning('消息内容不能为空')
      return
    }
    const current = messagesRef.current
    const index = current.findIndex((item) => item.id === editingMessageId)
    if (index < 0) return
    const history = current.slice(0, index)
    // 编辑只改用户输入，原有引用资料继续生效
    const keptReferences = current[index].references ?? []
    const block = buildAIWritingReferenceBlock(keptReferences)
    const prompt = block ? `${text}\n\n${block}` : text
    setEditingMessageId(null)
    setEditingText('')
    void runGeneration(
      history,
      prompt,
      text,
      text,
      keptReferences.length > 0 ? keptReferences : undefined
    )
  }

  /** 删除消息；删除用户消息时同时移除紧随其后的回复 */
  const handleDeleteMessage = (messageId: string): void => {
    if (streaming) return
    const current = messagesRef.current
    const index = current.findIndex((item) => item.id === messageId)
    if (index < 0) return
    const removed = new Set<string>([messageId])
    if (current[index].role === 'user' && current[index + 1]?.role === 'assistant') {
      removed.add(current[index + 1].id)
    }
    updateMessages((prev) => prev.filter((item) => !removed.has(item.id)))
  }

  /** 重新生成指定回复：复用该回复之前的会话与用户提示词 */
  const handleRegenerate = (targetId: string): void => {
    if (streaming) return
    const current = messagesRef.current
    const index = current.findIndex((item) => item.id === targetId)
    if (index < 0) return

    let userIndex = -1
    for (let i = index - 1; i >= 0; i--) {
      if (current[i].role === 'user') {
        userIndex = i
        break
      }
    }
    if (userIndex < 0) return

    const history = current.slice(0, userIndex)
    const userMessage = current[userIndex]
    void runGeneration(
      history,
      userMessage.prompt ?? '',
      userMessage.content,
      userMessage.userInput,
      userMessage.references
    )
  }

  /** 把回复写入正文：替换当前选区或在光标处插入 */
  const handleApply = (chatMessage: ChatMessage, mode: 'replace' | 'insert'): void => {
    const text = chatMessage.content.trim()
    if (!text) return

    if (mode === 'replace') {
      const snapshot = bridge.getSelectionSnapshot(0)
      if (!snapshot?.hasSelection) {
        message.warning('正文中已没有选中的内容，请改用“插入”')
        return
      }
      bridge.replaceSelection(text)
    } else {
      bridge.insertText(text)
    }

    message.success(mode === 'replace' ? '已替换选中内容' : '已插入到光标处')
  }

  /** 复制回复内容 */
  const handleCopy = (text: string): void => {
    void navigator.clipboard
      .writeText(text)
      .then(() => message.success('已复制'))
      .catch(() => message.error('复制失败'))
  }

  /** 追加一条引用，同一来源不重复附加 */
  const addReference = (reference: AIWritingReference): void => {
    setReferences((prev) => mergeReferences(prev, [reference]))
  }

  /** 删除引用 */
  const removeReference = (referenceId: string): void => {
    setReferences((prev) => prev.filter((item) => item.id !== referenceId))
  }

  /** 引用当前选中的正文 */
  const handleReferenceSelection = (): void => {
    const snapshot = bridge.getSelectionSnapshot(AI_WRITING_MAX_CONTEXT_LENGTH)
    const text = snapshot?.selectionText?.trim() ?? ''
    if (!text) {
      message.warning('请先在正文中选中要引用的内容')
      return
    }
    addReference({
      id: `selection_${Date.now()}`,
      type: 'selection',
      label: `选中正文 · ${text.length} 字`,
      content: text
    })
  }

  /** 引用某一章的正文：读取文件后截断到上限 */
  const handleReferenceChapter = async (chapter: {
    id: string
    title: string
    file: string
  }): Promise<void> => {
    setChapterPopoverOpen(false)
    try {
      const contents = await window.api.readChapters([{ file: chapter.file, novelPath }])
      const content = contents[0]?.content?.trim() ?? ''
      if (!content) {
        message.warning('该章节还没有正文内容')
        return
      }
      const clipped =
        content.length > AI_WRITING_MAX_CHAPTER_REFERENCE
          ? content.slice(0, AI_WRITING_MAX_CHAPTER_REFERENCE)
          : content
      addReference({
        id: `chapter_${chapter.id}`,
        type: 'chapter',
        label: `章节 · ${chapter.title}`,
        content: clipped
      })
    } catch {
      message.error('读取章节失败')
    }
  }

  /** 点击 @ 建议：把 @名称 补全到输入框，并附加设定引用 */
  const handleSelectMention = (entity: LoreEntity): void => {
    const text = input
    const index = text.lastIndexOf('@')
    const next = index >= 0 ? `${text.slice(0, index)}@${entity.name} ` : `${text}@${entity.name} `
    setInput(next)
    addReference(
      buildLoreReference(entity, loreTypeLabels.get(entity.type) ?? entity.type ?? '未分类')
    )
  }

  /** 保存写作偏好 */
  const saveMemory = (): void => {
    const next = memoryText.trim().slice(0, AI_WRITING_MAX_MEMORY_LENGTH)
    setMemory(next)
    localStorage.setItem(LocalStorageKeys.AI_WRITING_MEMORY, next)
    setMemoryOpen(false)
    message.success(next ? '已保存写作偏好' : '已清空写作偏好')
  }

  /** 清空写作偏好 */
  const clearMemory = (): void => {
    setMemoryText('')
  }

  /** 确认或拒绝动作工具，并把执行结果回传主进程 */
  const handleToolDecision = async (
    messageId: string,
    step: AIWritingToolStepData,
    approved: boolean
  ): Promise<void> => {
    let result = approved ? '已执行' : '用户拒绝写入正文'
    if (approved) {
      try {
        const parsed = JSON.parse(step.args || '{}') as { content?: unknown; target?: unknown }
        const content = typeof parsed.content === 'string' ? parsed.content : ''
        const snapshot = bridge.getSelectionSnapshot(0)
        if (!content.trim()) {
          result = '写入内容为空，未执行'
        } else if (!snapshot) {
          result = '正文编辑器未就绪，未写入'
        } else if (parsed.target === 'selection' && snapshot.hasSelection) {
          bridge.replaceSelection(content)
          result = '已替换当前选中的正文'
        } else {
          bridge.insertText(content)
          result = '已插入到光标处'
        }
      } catch {
        result = '写入正文失败'
      }
    }

    // 立即更新卡片状态，避免等待主进程期间仍显示“待确认”
    updateMessages((prev) =>
      prev.map((item) =>
        item.id === messageId
          ? {
              ...item,
              steps: (item.steps ?? []).map((entry) =>
                entry.id === step.id
                  ? {
                      ...entry,
                      status: (approved ? 'done' : 'rejected') as AIWritingToolStepData['status'],
                      summary: result
                    }
                  : entry
              )
            }
          : item
      )
    )

    const requestId = activeRequestIdRef.current
    if (!requestId) return
    try {
      await window.api.confirmWritingTool({
        requestId,
        toolCallId: step.id,
        approved,
        result
      })
    } catch {
      // 请求已结束时忽略，卡片状态已经更新
    }
  }

  // 选择类模式强制参考选区：界面开关置为开启并禁用
  const selectionForced = AI_WRITING_SELECTION_MODES.includes(mode)
  // 会话累计输出 token 估算
  const sessionTokens = messages.reduce(
    (sum, item) => sum + (item.role === 'assistant' && item.tokens ? item.tokens : 0),
    0
  )
  return (
    <div className="flex h-full w-full min-w-0 flex-col border-l border-base-300 bg-base-100 text-base-content">
      {/* 面板标题栏：新对话、服务设置与关闭 */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-base-300 bg-base-100 px-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold text-base-content">
            <EditOutlined className="text-primary" />
            AI 写作
          </div>
          <div className="truncate text-[11px] text-base-content/45">
            {settings
              ? activeProfile
                ? `${activeProfile.name} · ${activeModel}`
                : '未配置服务'
              : '加载中…'}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <div className="relative">
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              title="会话记录"
              aria-label="会话记录"
              aria-expanded={sessionsOpen}
              onClick={() => setSessionsOpen((open) => !open)}
            >
              <HistoryOutlined />
            </button>
            {sessionsOpen && (
              <div
                className="absolute right-0 top-full z-50 mt-2 w-64 rounded-box border border-base-300 bg-base-100 p-3 shadow-xl"
                onMouseDown={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-medium text-base-content/70">会话记录</span>
                  <button type="button" className="btn btn-ghost btn-xs" onClick={handleNewSession}>
                    新建
                  </button>
                </div>
                <div className="max-h-64 space-y-1 overflow-auto">
                  {sessions.map((session) => (
                    <div
                      key={session.id}
                      className={`flex items-center gap-1 rounded px-1.5 py-1 ${
                        session.id === activeSessionId ? 'bg-primary/10' : ''
                      }`}
                    >
                      {renamingSessionId === session.id ? (
                        <>
                          <input
                            className="input input-bordered input-xs min-w-0 flex-1"
                            autoFocus
                            value={renameValue}
                            onChange={(event) => setRenameValue(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') void commitRenameSession()
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            aria-label="保存会话名称"
                            onClick={commitRenameSession}
                          >
                            <CheckOutlined />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className={`min-w-0 flex-1 truncate text-left text-xs ${
                              session.id === activeSessionId
                                ? 'text-primary'
                                : 'text-base-content/70'
                            }`}
                            title={session.title}
                            onClick={() => handleSwitchSession(session.id)}
                          >
                            {session.title}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            aria-label="重命名会话"
                            onClick={() => startRenameSession(session)}
                          >
                            <EditOutlined />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs text-error"
                            aria-label="删除会话"
                            onClick={() => {
                              if (window.confirm('删除该会话？'))
                                void handleDeleteSession(session.id)
                            }}
                          >
                            <DeleteOutlined />
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            title="新建会话"
            aria-label="新建会话"
            onClick={handleNewSession}
          >
            <PlusOutlined />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            title={settingsExpanded ? '收起服务设置' : '展开服务设置'}
            aria-label="setting"
            aria-expanded={settingsExpanded}
            onClick={() => setSettingsExpanded((prev) => !prev)}
          >
            <SettingOutlined />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            title="关闭面板"
            aria-label="关闭面板"
            onClick={onClose}
          >
            <CloseOutlined />
          </button>
        </div>
      </div>

      {/* 服务配置：始终挂载以加载设置，折叠时仅隐藏 */}
      <div
        className={
          settingsExpanded
            ? 'max-h-72 shrink-0 overflow-y-auto border-b border-base-300 bg-base-200/40 px-2 py-2'
            : 'hidden'
        }
      >
        <LoreAISettingsPanel task="writing" onSettingsChange={setSettings} />
        <div className="mt-2 space-y-2 border-t border-base-300 px-1 pt-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex min-w-0 items-center gap-1 text-[11px] text-base-content/60">
              <span className="shrink-0">前文</span>
              <select
                className="select select-bordered select-xs min-w-0 flex-1"
                value={context.beforeLength}
                onChange={(event) => updateContext({ beforeLength: Number(event.target.value) })}
              >
                {AI_WRITING_BEFORE_LENGTH_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 items-center gap-1 text-[11px] text-base-content/60">
              <span className="shrink-0">后文</span>
              <select
                className="select select-bordered select-xs min-w-0 flex-1"
                value={context.afterLength}
                onChange={(event) => updateContext({ afterLength: Number(event.target.value) })}
              >
                {AI_WRITING_AFTER_LENGTH_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {value === 0 ? '不带' : String(value)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex items-center gap-1 text-[11px] text-base-content/60">
            <span className="shrink-0">历史</span>
            <select
              className="select select-bordered select-xs min-w-0 flex-1"
              value={context.historyLimit}
              onChange={(event) => updateContext({ historyLimit: Number(event.target.value) })}
            >
              {AI_WRITING_HISTORY_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {value === 0 ? '仅本次' : `${value} 条`}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-center justify-between text-[11px] text-base-content/60">
            <span>附带章节标题</span>
            <input
              type="checkbox"
              className="toggle toggle-xs toggle-primary"
              checked={context.includeChapterTitle}
              onChange={(event) => updateContext({ includeChapterTitle: event.target.checked })}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-base-content/60">
            <span>参考选中文本{selectionForced ? '（当前模式必选）' : ''}</span>
            <input
              type="checkbox"
              className="toggle toggle-xs toggle-primary"
              checked={context.includeSelection || selectionForced}
              disabled={selectionForced}
              onChange={(event) => updateContext({ includeSelection: event.target.checked })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex min-w-0 items-center gap-1 text-[11px] text-base-content/60">
              <span className="shrink-0">温度</span>
              <select
                className="select select-bordered select-xs min-w-0 flex-1"
                value={generation.temperature}
                onChange={(event) => updateGeneration({ temperature: Number(event.target.value) })}
              >
                {AI_WRITING_TEMPERATURE_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 items-center gap-1 text-[11px] text-base-content/60">
              <span className="shrink-0">最大输出</span>
              <select
                className="select select-bordered select-xs min-w-0 flex-1"
                value={generation.maxTokens}
                onChange={(event) => updateGeneration({ maxTokens: Number(event.target.value) })}
              >
                {AI_WRITING_MAX_TOKENS_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex items-center justify-between text-[11px] text-base-content/60">
            <span title="允许 AI 读取章节、搜索前文与设定库；写入正文前先请求确认">Agent 工具</span>
            <input
              type="checkbox"
              className="toggle toggle-xs toggle-primary"
              checked={generation.agentMode}
              onChange={(event) => updateGeneration({ agentMode: event.target.checked })}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-base-content/60">
            <span title="把当前章节对应关系图作为写作参考">使用关系图</span>
            <input
              type="checkbox"
              className="toggle toggle-xs toggle-primary"
              checked={useRelations}
              onChange={(event) => updateUseRelations(event.target.checked)}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-base-content/60">
            <span
              title={hasOutline ? '使用全书与当前卷大纲' : '尚未填写可用大纲'}
              className={hasOutline ? '' : 'text-base-content/30'}
            >
              使用大纲
            </span>
            <input
              type="checkbox"
              className="toggle toggle-xs toggle-primary"
              checked={hasOutline && useOutline}
              disabled={!hasOutline}
              onChange={(event) => updateUseOutline(event.target.checked)}
            />
          </div>
          <div className="flex justify-end">
            <button type="button" className="btn btn-ghost btn-xs" onClick={resetContext}>
              恢复默认上下文
            </button>
          </div>
        </div>
      </div>

      {/* 配置弹窗：从写作面板直接打开，保存后同步最新设置 */}
      {profilesOpen && settings && (
        <LoreAIProfilesModal
          open
          settings={settings}
          onClose={() => setProfilesOpen(false)}
          onChanged={setSettings}
        />
      )}

      {/* 消息列表 */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-auto px-3 py-4"
        onScroll={(event) => {
          const el = event.currentTarget
          stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
        }}
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <EditOutlined className="text-lg" />
            </div>
            <div className="text-sm font-medium text-base-content/70">开始一段写作构思</div>
            <div className="text-xs text-base-content/45">输入要求或留空发送以续写当前正文</div>
          </div>
        ) : (
          <div className="space-y-3">
            {messages.map((item) =>
              item.role === 'user' ? (
                <div key={item.id} className="group flex flex-col items-end gap-1">
                  {editingMessageId === item.id ? (
                    <div className="w-full space-y-1">
                      <textarea
                        className="textarea textarea-bordered w-full"
                        rows={4}
                        value={editingText}
                        onChange={(event) => setEditingText(event.target.value)}
                      />
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={cancelEditUserMessage}
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={submitEditUserMessage}
                        >
                          保存并重发
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex max-w-[85%] flex-col items-end gap-1">
                        {/* 引用标签：只展示来源，不重复展示资料正文 */}
                        {item.references && item.references.length > 0 && (
                          <div className="flex flex-wrap justify-end gap-1">
                            {item.references.map((reference) => (
                              <span key={reference.id} className="badge badge-info badge-sm">
                                {reference.label}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary px-3 py-2 text-sm text-primary-content">
                          {item.content}
                        </div>
                      </div>
                      {!streaming && (
                        <div className="flex items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            title="编辑并重发"
                            aria-label="编辑并重发"
                            onClick={() => startEditUserMessage(item)}
                          >
                            <EditOutlined />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs text-error"
                            title="删除该消息及回复"
                            aria-label="删除该消息及回复"
                            onClick={() => handleDeleteMessage(item.id)}
                          >
                            <DeleteOutlined />
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div key={item.id} className="space-y-1">
                  {/* 回退等非致命提示 */}
                  {item.notices?.map((notice, index) => (
                    <div key={`${item.id}_notice_${index}`} className="text-[11px] text-amber-500">
                      {notice}
                    </div>
                  ))}

                  {/* Agent 工具步骤卡片 */}
                  {item.steps && item.steps.length > 0 && (
                    <div className="space-y-1">
                      {item.steps.map((step) => (
                        <AIWritingToolStep
                          key={step.id}
                          step={step}
                          canConfirm={streaming}
                          onConfirm={() => void handleToolDecision(item.id, step, true)}
                          onReject={() => void handleToolDecision(item.id, step, false)}
                        />
                      ))}
                    </div>
                  )}

                  <div className="whitespace-pre-wrap break-words rounded-2xl rounded-bl-md border border-base-300 bg-base-200/50 px-3 py-2.5 text-sm leading-6 text-base-content">
                    {item.content}
                    {item.status === 'streaming' && (
                      <span className="ml-0.5 inline-block animate-pulse text-indigo-500">▍</span>
                    )}
                    {item.status === 'streaming' && !item.content && (
                      <span className="text-xs text-base-content/50">正在生成…</span>
                    )}
                  </div>

                  {item.status === 'error' && (
                    <div className="text-xs text-red-500">{item.error || '生成失败'}</div>
                  )}
                  {item.status === 'stopped' && (
                    <div className="text-xs text-base-content/50">已停止生成</div>
                  )}
                  {item.status !== 'streaming' && (item.elapsedMs || item.tokens) && (
                    <div className="text-[11px] text-base-content/50">
                      {item.elapsedMs ? `${(item.elapsedMs / 1000).toFixed(1)} 秒` : ''}
                      {item.elapsedMs && item.tokens ? ' · ' : ''}
                      {item.tokens ? `≈ ${item.tokens} tokens` : ''}
                    </div>
                  )}

                  {item.content.trim() && item.status !== 'streaming' && (
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => handleApply(item, 'insert')}
                      >
                        插入
                      </button>
                      {item.hasSelection && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() => handleApply(item, 'replace')}
                        >
                          替换选区
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        title="复制"
                        aria-label="复制"
                        onClick={() => handleCopy(item.content)}
                      >
                        <CopyOutlined />
                      </button>
                      {!streaming && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() => handleRegenerate(item.id)}
                        >
                          <ReloadOutlined />
                          重新生成
                        </button>
                      )}
                      {!streaming && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs text-error"
                          title="删除该回复"
                          aria-label="删除该回复"
                          onClick={() => handleDeleteMessage(item.id)}
                        >
                          <DeleteOutlined />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )
            )}
          </div>
        )}
      </div>

      {/* 输入框与快捷设置：输入框已抽成独立组件 */}
      <AIWritingComposer
        value={input}
        onChange={setInput}
        onSend={handleSend}
        onStop={handleStop}
        streaming={streaming}
        disabled={!configured}
        selectionLength={selectionLength}
        usageSummary={sessionTokens > 0 ? `会话 ≈ ${sessionTokens} tokens` : undefined}
        onFocus={refreshSelectionLength}
        references={
          references.length > 0 || mentionCandidates.length > 0 ? (
            <div className="mb-1.5 space-y-1">
              {/* @ 设定建议：点击补全并附加引用 */}
              {mentionCandidates.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 rounded-md border border-indigo-100 bg-indigo-50/60 px-1 py-1">
                  <span className="shrink-0 text-[11px] text-indigo-400">@ 设定</span>
                  {mentionCandidates.map((entity) => (
                    <button
                      key={entity.id}
                      type="button"
                      className="badge badge-info badge-sm cursor-pointer"
                      onClick={() => handleSelectMention(entity)}
                    >
                      {entity.name}
                    </button>
                  ))}
                </div>
              )}
              {/* 已附加的引用 */}
              {references.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {references.map((reference) => (
                    <span key={reference.id} className="badge badge-outline badge-sm gap-1">
                      {reference.label}
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        aria-label={`移除引用${reference.label}`}
                        onClick={() => removeReference(reference.id)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : undefined
        }
      >
        <div className="space-y-1.5">
          {/* 快捷指令：内置指令 + 自定义指令，可横向滚动 */}
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {BUILTIN_COMMANDS.map((command) => (
              <button
                key={command.id}
                type="button"
                className="btn btn-ghost btn-xs shrink-0 text-[11px] text-base-content/60"
                onClick={() => applyQuickCommand(command)}
              >
                {command.label}
              </button>
            ))}
            {customCommands.map((command) => (
              <span key={command.id} className="badge badge-outline badge-sm shrink-0 gap-1">
                <button
                  type="button"
                  className="cursor-pointer"
                  onClick={() => applyQuickCommand(command)}
                >
                  {command.label}
                </button>
                <button
                  type="button"
                  aria-label={`删除快捷指令${command.label}`}
                  onClick={() => handleDeleteCustomCommand(command.id)}
                >
                  ×
                </button>
              </span>
            ))}
            <div className="relative">
              <button
                type="button"
                className="btn btn-ghost btn-xs shrink-0"
                title="把当前输入保存为快捷指令"
                aria-label="保存为快捷指令"
                onClick={() => {
                  setCommandPopoverOpen((open) => !open)
                  if (!commandPopoverOpen) {
                    setCommandLabel('')
                    setCommandPrompt(input.trim())
                  }
                }}
              >
                <PlusOutlined />
              </button>
              {commandPopoverOpen && (
                <div className="absolute bottom-full left-0 z-50 mb-2 w-56 space-y-2 rounded-box border border-base-300 bg-base-100 p-3 shadow-xl">
                  <input
                    className="input input-bordered input-sm w-full"
                    placeholder="指令名称"
                    value={commandLabel}
                    onChange={(event) => setCommandLabel(event.target.value)}
                  />
                  <textarea
                    className="textarea textarea-bordered textarea-sm w-full"
                    rows={3}
                    placeholder="提示词内容"
                    value={commandPrompt}
                    onChange={(event) => setCommandPrompt(event.target.value)}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleSaveCustomCommand}
                    >
                      保存
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 引用当前选中正文 */}
            <button
              type="button"
              className="btn btn-ghost btn-xs shrink-0"
              title="引用正文中选中的内容"
              aria-label="引用正文中选中的内容"
              onClick={handleReferenceSelection}
            >
              <SelectOutlined />
            </button>

            {/* 引用整章正文 */}
            <div className="relative">
              <button
                type="button"
                className="btn btn-ghost btn-xs shrink-0"
                title="引用整章正文"
                aria-label="引用整章正文"
                aria-expanded={chapterPopoverOpen}
                onClick={() => setChapterPopoverOpen((open) => !open)}
              >
                <FileTextOutlined />
              </button>
              {chapterPopoverOpen && (
                <div className="absolute bottom-full right-0 z-50 mb-2 max-h-64 w-56 overflow-y-auto rounded-box border border-base-300 bg-base-100 p-2 shadow-xl">
                  {chapterVolumes.every((volume) => volume.chapters.length === 0) ? (
                    <div className="px-1 py-2 text-[11px] text-base-content/50">
                      还没有可引用的章节
                    </div>
                  ) : (
                    chapterVolumes.map((volume) => (
                      <div key={volume.id} className="mb-1">
                        <div className="px-1 py-0.5 text-[11px] text-base-content/50">
                          {volume.title}
                        </div>
                        {volume.chapters.map((chapter) => (
                          <button
                            key={chapter.id}
                            type="button"
                            className="block w-full truncate rounded px-1 py-1 text-left text-[12px] text-base-content/70 hover:bg-base-200"
                            onClick={() => void handleReferenceChapter(chapter)}
                          >
                            {chapter.title}
                          </button>
                        ))}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 模式与服务：常驻控制保持精简，高级设置折叠到标题栏 */}
          <div className="flex items-center gap-1.5">
            <select
              className="select select-bordered select-xs w-[92px] shrink-0"
              value={mode}
              onChange={(event) => setMode(event.target.value as AIWritingMode)}
            >
              {(Object.keys(AI_WRITING_MODE_LABELS) as AIWritingMode[]).map((item) => (
                <option key={item} value={item}>
                  {AI_WRITING_MODE_LABELS[item]}
                </option>
              ))}
            </select>
            <div className="relative min-w-0 flex-1">
              <button
                type="button"
                className="min-w-0 w-full truncate text-left text-[11px] text-base-content/45"
                aria-expanded={servicePopoverOpen}
                onClick={() => setServicePopoverOpen((open) => !open)}
              >
                {activeProfile
                  ? `${activeProfile.name} · ${activeModel || '未选择模型'}`
                  : '未配置 AI 服务'}
              </button>
              {servicePopoverOpen && (
                <div className="absolute bottom-full left-0 z-50 mb-2 w-64 space-y-2 rounded-box border border-base-300 bg-base-100 p-3 shadow-xl">
                  <div className="space-y-1">
                    <div className="text-[11px] text-base-content/50">供应商</div>
                    <select
                      className="select select-bordered select-sm w-full"
                      value={activeProfile?.id ?? ''}
                      disabled={!settings || settings.profiles.length === 0}
                      onChange={(event) => handleProfileSelect(event.target.value)}
                    >
                      <option value="" disabled>
                        选择 AI 供应商
                      </option>
                      {(settings?.profiles ?? []).map((profile) => (
                        <option key={profile.id} value={profile.id}>
                          {profile.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <div className="text-[11px] text-base-content/50">模型</div>
                    <select
                      className="select select-bordered select-sm w-full"
                      value={activeModel}
                      disabled={!activeProfile}
                      onChange={(event) => handleModelSelect(event.target.value)}
                    >
                      <option value="" disabled>
                        选择模型
                      </option>
                      {modelOptions.map((model) => (
                        <option key={model} value={model}>
                          {model}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-xs shrink-0"
              title="管理 AI 服务、密钥与模型"
              aria-label="管理 AI 服务、密钥与模型"
              disabled={!settings}
              onClick={() => setProfilesOpen(true)}
            >
              <SettingOutlined />
            </button>
          </div>
          {/* 尚未配置服务时给出明确入口，避免找不到设置位置 */}
          {settings && settings.profiles.length === 0 && (
            <div className="text-[11px] text-amber-500">
              还没有 AI 服务，点击右侧设置按钮添加供应商与模型
            </div>
          )}
          {/* 长期写作偏好：每次请求自动携带 */}
          <div className="flex items-center justify-between gap-2 text-[11px] text-base-content/60">
            <span className="min-w-0 truncate" title={memory || '未设置长期写作偏好'}>
              写作偏好{memory ? `：${memory.replace(/\s+/g, ' ').slice(0, 12)}…` : '（未设置）'}
            </span>
            <div className="relative">
              <button
                type="button"
                className="btn btn-ghost btn-xs shrink-0"
                aria-expanded={memoryOpen}
                onClick={() => {
                  setMemoryOpen((open) => !open)
                  if (!memoryOpen) setMemoryText(memory)
                }}
              >
                编辑
              </button>
              {memoryOpen && (
                <div className="absolute bottom-full right-0 z-50 mb-2 w-64 space-y-2 rounded-box border border-base-300 bg-base-100 p-3 shadow-xl">
                  <div className="text-[11px] text-base-content/50">
                    长期偏好会随每次写作请求发送，例如文风、视角与用词习惯。
                  </div>
                  <textarea
                    className="textarea textarea-bordered textarea-sm w-full"
                    rows={4}
                    maxLength={AI_WRITING_MAX_MEMORY_LENGTH}
                    placeholder="例如：第三人称、克制描写、少用成语"
                    value={memoryText}
                    onChange={(event) => setMemoryText(event.target.value)}
                  />
                  <div className="flex justify-between">
                    <button type="button" className="btn btn-sm" onClick={clearMemory}>
                      清空
                    </button>
                    <button type="button" className="btn btn-primary btn-sm" onClick={saveMemory}>
                      保存
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </AIWritingComposer>
    </div>
  )
}
