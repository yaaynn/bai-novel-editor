/**
 * AI 写作（流式聊天）的共享类型与常量。
 * 渲染层负责采集选区/上下文与展示流式结果，模型调用与密钥留在主进程。
 */

/** 写作模式：决定本次生成的约束与是否必须选中文本 */
export type AIWritingMode = 'free' | 'continue' | 'polish' | 'expand' | 'shorten'

/** 模式中文名：输入框下方与后端提示共用 */
export const AI_WRITING_MODE_LABELS: Record<AIWritingMode, string> = {
  free: '自由',
  continue: '续写',
  polish: '润色',
  expand: '扩写',
  shorten: '缩写'
}

/** 必须先选中正文才能使用的模式 */
export const AI_WRITING_SELECTION_MODES: AIWritingMode[] = ['polish', 'expand', 'shorten']

/** 聊天消息角色 */
export type AIWritingChatRole = 'user' | 'assistant'

/** 一条聊天消息 */
export interface AIWritingChatMessage {
  role: AIWritingChatRole
  content: string
}

/** 发起一次流式写作请求 */
export interface AIWritingStreamRequest {
  /** 渲染层生成的请求 id，用于匹配流事件与取消 */
  requestId: string
  /** 最近的多轮对话；最后一条必须是用户消息 */
  messages: AIWritingChatMessage[]
  /** 当前选中的正文 */
  selection: string
  /** 光标/选区之前的上文 */
  before: string
  /** 光标/选区之后的下文 */
  after: string
  /** 章节标题，帮助模型理解当前场景 */
  chapterTitle?: string
  /** 本次写作模式；缺省按自由模式处理 */
  mode?: AIWritingMode
  /**
   * 本次请求的系统提示词；提供时替代写作任务的默认系统提示。
   * 行内 AI 建议用它实现自定义提示词。
   */
  systemPrompt?: string
  /** 临时指定的配置 id；缺省使用写作任务的默认配置 */
  profileId?: string
  /** 临时指定的模型；必须在配置的启用模型内 */
  model?: string
  /** 本次请求使用的上下文设置；缺省使用默认值 */
  context?: Partial<AIWritingContextSettings>
  /** 采样温度，0-2；缺省使用 0.8 */
  temperature?: number
  /** 最大输出 tokens；缺省不限制 */
  maxTokens?: number
  /** 当前小说根路径：Agent 模式读取章节时使用 */
  novelPath?: string
  /** 当前工作区根路径：设定库 .lore 存放在这里 */
  workspacePath?: string
  /** 是否开启 Agent 工具调用；缺省关闭 */
  agentMode?: boolean
  /**
   * 生成用途：writing（默认写作）或 tool（工具生成）。
   * tool 模式下主进程只使用请求自带的系统提示词与消息，不追加写作指令与写作背景。
   */
  purpose?: 'writing' | 'tool'
  /** 作者的长期写作偏好；会拼入系统提示 */
  memory?: string
  /** 是否携带当前小说的关系图摘要；缺省不携带 */
  includeRelations?: boolean
  /** 当前章节 id：用于选择与章节绑定的关系图版本 */
  chapterId?: string
  /**
   * 故事大纲：总大纲与当前卷大纲拼成的背景资料。
   * 仅写作模式使用，工具生成模式忽略。
   */
  outline?: string
}

/** 引用类型：选区、章节或设定条目 */
export type AIWritingReferenceType = 'selection' | 'chapter' | 'lore'

/** 一条附加到消息上的参考资料 */
export interface AIWritingReference {
  /** 去重与删除使用的唯一 id */
  id: string
  type: AIWritingReferenceType
  /** 界面展示名，例如“章节 · 第二章 发展” */
  label: string
  /** 拼入提示词的正文内容 */
  content: string
}

/** 单条章节引用的最大字数 */
export const AI_WRITING_MAX_CHAPTER_REFERENCE = 8000

/** 单条设定引用的最大字数 */
export const AI_WRITING_MAX_LORE_REFERENCE = 2000

/** 所有引用拼装后的总字数上限，超出时截断 */
export const AI_WRITING_MAX_REFERENCES_LENGTH = 12000

/** 长期写作偏好的最大字数 */
export const AI_WRITING_MAX_MEMORY_LENGTH = 2000

/** 关系图摘要拼入系统提示的最大字数 */
export const AI_WRITING_MAX_RELATIONS_LENGTH = 4000

/** 故事大纲拼入系统提示的最大字数 */
export const AI_WRITING_MAX_OUTLINE_LENGTH = 8000

/** 引用类型的中文说明：拼装资料块时使用 */
const REFERENCE_TYPE_LABELS: Record<AIWritingReferenceType, string> = {
  selection: '选中正文',
  chapter: '章节正文',
  lore: '设定资料'
}

/**
 * 把引用拼成提示词末尾的【参考资料】块。
 * 总长度超出上限时按顺序截断，并注明已截断。
 */
export function buildAIWritingReferenceBlock(references: AIWritingReference[]): string {
  if (references.length === 0) return ''

  const parts: string[] = ['【参考资料】']
  let used = 0
  let truncated = false

  for (const reference of references) {
    const header = `《${reference.label}》（${REFERENCE_TYPE_LABELS[reference.type]}）`
    const content = reference.content.trim()
    if (!content) continue

    const remaining = AI_WRITING_MAX_REFERENCES_LENGTH - used
    if (remaining <= 0) {
      truncated = true
      break
    }
    const body = content.length > remaining ? content.slice(0, remaining) : content
    if (body.length < content.length) truncated = true
    parts.push(`\n${header}\n${body}`)
    used += body.length + header.length
  }

  if (parts.length === 1) return ''
  if (truncated) parts.push('\n（参考资料过长，已截断）')
  return parts.join('\n')
}

/** 从本地恢复引用列表，过滤结构非法的条目 */
export function normalizeAIWritingReferences(raw: unknown): AIWritingReference[] {
  if (!Array.isArray(raw)) return []
  const result: AIWritingReference[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const value = item as Record<string, unknown>
    if (typeof value.id !== 'string' || !value.id) continue
    const type = value.type
    if (type !== 'selection' && type !== 'chapter' && type !== 'lore') continue
    if (typeof value.label !== 'string' || !value.label.trim()) continue
    if (typeof value.content !== 'string' || !value.content.trim()) continue
    result.push({
      id: value.id,
      type,
      label: value.label.trim(),
      content: value.content
    })
  }
  return result
}

/** 工具调用名称 */
export type AIWritingToolName =
  | 'list_chapters'
  | 'read_chapter'
  | 'search_text'
  | 'search_lore'
  | 'insert_text'

/** 工具名称到中文标签的映射：界面步骤卡片使用 */
export const AI_WRITING_TOOL_LABELS: Record<AIWritingToolName, string> = {
  list_chapters: '查看章节列表',
  read_chapter: '阅读章节',
  search_text: '全文搜索',
  search_lore: '查询设定',
  insert_text: '写入正文'
}

/** 需要用户确认后才能执行的动作类工具 */
export const AI_WRITING_ACTION_TOOLS: AIWritingToolName[] = ['insert_text']

/** 渲染层回传工具确认结果 */
export interface AIWritingToolConfirmRequest {
  /** 对应的写作请求 id */
  requestId: string
  /** 模型生成的工具调用 id */
  toolCallId: string
  /** 用户是否同意执行 */
  approved: boolean
  /** 执行结果或失败原因，回传给模型继续对话 */
  result?: string
}

/** 可选的采样温度 */
export const AI_WRITING_TEMPERATURE_OPTIONS = [0.4, 0.7, 0.8, 1.0, 1.2]

/** 可选的最大输出 tokens */
export const AI_WRITING_MAX_TOKENS_OPTIONS = [1024, 2048, 4096, 8192]

/** 默认采样温度 */
export const AI_WRITING_DEFAULT_TEMPERATURE = 0.8

/** 默认最大输出 tokens；0 表示不限制 */
export const AI_WRITING_DEFAULT_MAX_TOKENS = 4096

/** 写作上下文设置：控制每次请求携带的前后文、历史与附加信息 */
export interface AIWritingContextSettings {
  /** 携带的上文字数 */
  beforeLength: number
  /** 携带的下文字数；0 表示不携带后文 */
  afterLength: number
  /** 最多携带的对话消息条数；0 表示只发送本次消息 */
  historyLimit: number
  /** 是否携带章节标题 */
  includeChapterTitle: boolean
  /** 是否把选中文本作为参考；润色/扩写/缩写模式始终需要 */
  includeSelection: boolean
}

/** 默认上下文设置 */
export const AI_WRITING_DEFAULT_CONTEXT: AIWritingContextSettings = {
  beforeLength: 4000,
  afterLength: 4000,
  historyLimit: 20,
  includeChapterTitle: true,
  includeSelection: true
}

/** 界面可选的前文长度 */
export const AI_WRITING_BEFORE_LENGTH_OPTIONS = [1000, 2000, 4000, 8000]

/** 界面可选的后文长度 */
export const AI_WRITING_AFTER_LENGTH_OPTIONS = [0, 1000, 2000, 4000]

/** 界面可选的对话消息条数 */
export const AI_WRITING_HISTORY_OPTIONS = [0, 5, 10, 20]

/** 把数字限制在范围内，非法值回退 */
function clampInteger(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback
  return Math.min(max, Math.max(min, number))
}

/**
 * 规范化上下文设置：
 * 数值限制在允许范围内，布尔值仅接受明确的 false，其余回退默认。
 */
export function normalizeAIWritingContextSettings(
  input?: Partial<AIWritingContextSettings> | null
): AIWritingContextSettings {
  const raw = input ?? {}
  return {
    beforeLength: clampInteger(
      raw.beforeLength,
      0,
      AI_WRITING_MAX_CONTEXT_LENGTH,
      AI_WRITING_DEFAULT_CONTEXT.beforeLength
    ),
    afterLength: clampInteger(
      raw.afterLength,
      0,
      AI_WRITING_MAX_CONTEXT_LENGTH,
      AI_WRITING_DEFAULT_CONTEXT.afterLength
    ),
    historyLimit: clampInteger(
      raw.historyLimit,
      0,
      AI_WRITING_MAX_HISTORY,
      AI_WRITING_DEFAULT_CONTEXT.historyLimit
    ),
    includeChapterTitle: raw.includeChapterTitle !== false,
    includeSelection: raw.includeSelection !== false
  }
}

/** 主进程推送的流事件 */
export type AIWritingStreamEvent =
  | { requestId: string; type: 'delta'; delta: string }
  | { requestId: string; type: 'done'; text: string }
  | { requestId: string; type: 'stopped' }
  | { requestId: string; type: 'error'; error: string }
  /** 只读工具开始执行 */
  | { requestId: string; type: 'tool-start'; toolCallId: string; name: string; args: string }
  /** 只读工具执行完成 */
  | {
      requestId: string
      type: 'tool-result'
      toolCallId: string
      name: string
      status: 'done' | 'error'
      summary: string
    }
  /** 动作类工具等待用户确认 */
  | { requestId: string; type: 'tool-confirm'; toolCallId: string; name: string; args: string }
  /** 非致命提示，例如服务不支持工具调用时的回退说明 */
  | { requestId: string; type: 'notice'; message: string }

/** 开始流式写作的结果；失败时 error 说明原因 */
export interface AIWritingStreamStartResult {
  success: boolean
  error?: string
}

/** 单次请求允许的最大选中文本长度 */
export const AI_WRITING_MAX_SELECTION_LENGTH = 12000

/** 上文与下文各自允许的最大长度 */
export const AI_WRITING_MAX_CONTEXT_LENGTH = 8000

/** 单条聊天消息的最大长度 */
export const AI_WRITING_MAX_MESSAGE_LENGTH = 8000

/** 最多携带的历史消息条数 */
export const AI_WRITING_MAX_HISTORY = 20

/** 输入框允许的最大字数 */
export const AI_WRITING_MAX_INPUT_LENGTH = 2000
