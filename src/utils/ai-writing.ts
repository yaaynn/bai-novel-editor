/**
 * AI 写作的共享类型与常量。
 * 渲染层只负责采集选区/上下文与展示结果，模型调用与密钥留在主进程。
 */

/** 写作动作类型 */
export type AIWritingAction = 'continue' | 'polish' | 'expand' | 'shorten' | 'custom'

/** 动作中文名：界面按钮展示 */
export const AI_WRITING_ACTION_LABELS: Record<AIWritingAction, string> = {
  continue: '续写',
  polish: '润色',
  expand: '扩写',
  shorten: '缩写',
  custom: '自定义'
}

/** 需要先选中正文才能执行的动作 */
export const AI_WRITING_SELECTION_ACTIONS: AIWritingAction[] = ['polish', 'expand', 'shorten']

/** 只有一个选区/光标位置的写作快照，由编辑器桥接层提供 */
export interface AIWritingRequest {
  action: AIWritingAction
  /** 自定义写作要求，仅 custom 动作使用 */
  instruction?: string
  /** 选中的正文；续写时可以为空 */
  selection: string
  /** 选区/光标之前的上文 */
  before: string
  /** 选区/光标之后的下文 */
  after: string
  /** 章节标题，帮助模型理解当前场景 */
  chapterTitle?: string
}

/** 写作结果：text 为可直接写入正文的纯文本 */
export interface AIWritingResult {
  success: boolean
  error?: string
  text?: string
}

/** 单次请求允许的最大选中文本长度 */
export const AI_WRITING_MAX_SELECTION_LENGTH = 12000

/** 上文与下文各自允许的最大长度 */
export const AI_WRITING_MAX_CONTEXT_LENGTH = 4000

/** 自定义写作要求的最大长度 */
export const AI_WRITING_MAX_INSTRUCTION_LENGTH = 2000
