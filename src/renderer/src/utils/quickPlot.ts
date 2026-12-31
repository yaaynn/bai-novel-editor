/**
 * Cmd+I 快速剧情浮层的纯逻辑：配置解析、请求构造与流事件归并。
 */
import type {
  AIWritingContextSettings,
  AIWritingStreamEvent,
  AIWritingStreamRequest
} from '../../../utils/ai-writing'
import type { LoreAIProfile, LoreAISettings } from '../../../utils/lore-ai'
import type { EditorSelectionSnapshot } from '../editor/editor-bridge'

/** 解析本次请求使用的服务与模型；与 AI 写作面板的选择优先级一致 */
export function resolveQuickPlotTarget(
  settings: LoreAISettings | null,
  profileId: string | null,
  modelId: string | null
): { profile: LoreAIProfile; model: string } | null {
  const profile =
    settings?.profiles.find((item) => item.id === profileId) ??
    settings?.profiles.find((item) => item.id === settings.defaults.writing) ??
    settings?.profiles[0]
  if (!profile) return null

  const options = Array.from(
    new Set([profile.model, ...(profile.enabledModels ?? [])].filter(Boolean))
  )
  const model = modelId && options.includes(modelId) ? modelId : profile.model
  if (!model) return null
  return { profile, model }
}

/** 构造快速剧情请求的全部输入 */
export interface BuildQuickPlotRequestParams {
  requestId: string
  prompt: string
  profile: LoreAIProfile
  model: string
  snapshot: EditorSelectionSnapshot
  context: AIWritingContextSettings
  temperature: number
  maxTokens: number
  referenceBlock?: string
  memory?: string
  chapterTitle?: string
  chapterId?: string
  novelPath: string
  workspacePath: string
  outlineContext?: string
  useOutline: boolean
  useRelations: boolean
}

/** 按写作面板上下文设置构造单轮流式写作请求 */
export function buildQuickPlotRequest(
  params: BuildQuickPlotRequestParams
): AIWritingStreamRequest {
  const trimmedPrompt = params.prompt.trim()
  const prompt = params.referenceBlock
    ? `${trimmedPrompt}\n\n${params.referenceBlock}`
    : trimmedPrompt

  return {
    requestId: params.requestId,
    messages: [{ role: 'user', content: prompt }],
    selection: params.context.includeSelection ? params.snapshot.selectionText : '',
    before:
      params.context.beforeLength > 0
        ? params.snapshot.before.slice(-params.context.beforeLength)
        : '',
    after:
      params.context.afterLength > 0
        ? params.snapshot.after.slice(0, params.context.afterLength)
        : '',
    chapterTitle: params.context.includeChapterTitle ? params.chapterTitle : undefined,
    mode: 'free',
    profileId: params.profile.id,
    model: params.model,
    context: params.context,
    temperature: params.temperature,
    maxTokens: params.maxTokens,
    agentMode: false,
    novelPath: params.novelPath,
    workspacePath: params.workspacePath,
    memory: params.memory || undefined,
    outline: params.useOutline && params.outlineContext?.trim() ? params.outlineContext : undefined,
    includeRelations: params.useRelations,
    chapterId: params.chapterId
  }
}

/** 浮层内的流式生成状态 */
export interface QuickPlotStreamState {
  text: string
  status: 'streaming' | 'done' | 'stopped' | 'error'
  error?: string
}

/** 浮层的流会话：活动请求 id 与当前流式状态 */
export interface QuickPlotStreamSession {
  requestId: string | null
  state: QuickPlotStreamState
}

/** 归并当前请求的流事件；非当前请求或工具/提示事件原样忽略 */
export function applyQuickPlotStreamEvent(
  state: QuickPlotStreamState,
  event: AIWritingStreamEvent,
  activeRequestId: string
): QuickPlotStreamState {
  if (event.requestId !== activeRequestId) return state

  switch (event.type) {
    case 'delta':
      return { text: state.text + event.delta, status: 'streaming' }
    case 'done':
      return { text: event.text, status: 'done' }
    case 'stopped':
      return { text: state.text, status: 'stopped' }
    case 'error':
      return { text: state.text, status: 'error', error: event.error }
    default:
      return state
  }
}

/** 用户点击「停止」：取消活动请求，但保留已生成的半截草稿并结束 streaming 状态 */
export function stopQuickPlotSession(session: QuickPlotStreamSession): QuickPlotStreamSession {
  return {
    requestId: null,
    state: { text: session.state.text, status: 'stopped' }
  }
}

/** 按 requestId 隔离并归并事件；仅当前请求的终止事件清空活动请求 id */
export function consumeQuickPlotStreamEvent(
  session: QuickPlotStreamSession,
  event: AIWritingStreamEvent
): QuickPlotStreamSession {
  if (!session.requestId || event.requestId !== session.requestId) return session
  const state = applyQuickPlotStreamEvent(session.state, event, session.requestId)
  const terminal = event.type === 'done' || event.type === 'stopped' || event.type === 'error'
  return { requestId: terminal ? null : session.requestId, state }
}
