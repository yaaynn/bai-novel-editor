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
  /** 临时指定的配置 id；缺省使用写作任务的默认配置 */
  profileId?: string
  /** 临时指定的模型；必须在配置的启用模型内 */
  model?: string
}

/** 主进程推送的流事件 */
export type AIWritingStreamEvent =
  | { requestId: string; type: 'delta'; delta: string }
  | { requestId: string; type: 'done'; text: string }
  | { requestId: string; type: 'stopped' }
  | { requestId: string; type: 'error'; error: string }

/** 开始流式写作的结果；失败时 error 说明原因 */
export interface AIWritingStreamStartResult {
  success: boolean
  error?: string
}

/** 单次请求允许的最大选中文本长度 */
export const AI_WRITING_MAX_SELECTION_LENGTH = 12000

/** 上文与下文各自允许的最大长度 */
export const AI_WRITING_MAX_CONTEXT_LENGTH = 4000

/** 单条聊天消息的最大长度 */
export const AI_WRITING_MAX_MESSAGE_LENGTH = 8000

/** 最多携带的历史消息条数 */
export const AI_WRITING_MAX_HISTORY = 20

/** 输入框允许的最大字数 */
export const AI_WRITING_MAX_INPUT_LENGTH = 2000
