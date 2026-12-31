import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent } from 'react'
import { message } from './notifications'
import type { EditorBridge, EditorSelectionSnapshot } from '../editor/editor-bridge'
import type { LoreEntity, LoreFile } from '../../../utils/lore'
import type { LoreAISettings } from '../../../utils/lore-ai'
import { useLore } from '../providers/LoreProvider'
import { LocalStorageKeys } from '../utils/LocalStorageKeys'
import {
  AI_WRITING_DEFAULT_CONTEXT,
  AI_WRITING_DEFAULT_MAX_TOKENS,
  AI_WRITING_DEFAULT_TEMPERATURE,
  AI_WRITING_MAX_CONTEXT_LENGTH,
  AI_WRITING_MAX_INPUT_LENGTH,
  AI_WRITING_MAX_LORE_REFERENCE,
  AI_WRITING_MAX_MEMORY_LENGTH,
  buildAIWritingReferenceBlock,
  normalizeAIWritingContextSettings,
  type AIWritingContextSettings,
  type AIWritingReference
} from '../../../utils/ai-writing'
import {
  buildQuickPlotRequest,
  consumeQuickPlotStreamEvent,
  resolveQuickPlotTarget,
  stopQuickPlotSession,
  type QuickPlotStreamState
} from '../utils/quickPlot'

interface QuickPlotPaletteProps {
  open: boolean
  onClose: () => void
  bridge: EditorBridge
  novelPath: string
  chapterTitle: string
  chapterId: string
  outlineContext?: string
}

interface QuickPlotConfig {
  settings: LoreAISettings | null
  profileId: string | null
  model: string | null
  context: AIWritingContextSettings
  temperature: number
  maxTokens: number
  memory: string
  useOutline: boolean
  useRelations: boolean
}

/** 安全读取本地设置，SSR 或存储不可用时返回 null */
function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** 读取写作面板已保存的配置，保证 Cmd+I 与右侧面板使用同一套服务与偏好 */
function loadQuickPlotConfig(novelPath: string): QuickPlotConfig {
  let context = { ...AI_WRITING_DEFAULT_CONTEXT }
  try {
    const raw = readStorage(LocalStorageKeys.AI_WRITING_CONTEXT)
    if (raw) context = normalizeAIWritingContextSettings(JSON.parse(raw))
  } catch {
    // 本地设置不可用时回退默认
  }

  let temperature = AI_WRITING_DEFAULT_TEMPERATURE
  let maxTokens = AI_WRITING_DEFAULT_MAX_TOKENS
  try {
    const raw = readStorage(LocalStorageKeys.AI_WRITING_GENERATION)
    if (raw) {
      const parsed = JSON.parse(raw) as { temperature?: unknown; maxTokens?: unknown }
      if (typeof parsed.temperature === 'number' && Number.isFinite(parsed.temperature)) {
        temperature = Math.min(2, Math.max(0, parsed.temperature))
      }
      if (typeof parsed.maxTokens === 'number' && Number.isFinite(parsed.maxTokens)) {
        maxTokens = Math.min(8192, Math.max(256, Math.round(parsed.maxTokens)))
      }
    }
  } catch {
    // 本地设置不可用时回退默认
  }

  const memory = (readStorage(LocalStorageKeys.AI_WRITING_MEMORY) ?? '').slice(
    0,
    AI_WRITING_MAX_MEMORY_LENGTH
  )
  const outline = readStorage(`${LocalStorageKeys.AI_WRITING_OUTLINE_ENABLED}:${novelPath}`)
  const useOutline = outline === null ? true : outline === '1'
  const useRelations =
    readStorage(`${LocalStorageKeys.AI_WRITING_RELATIONS_ENABLED}:${novelPath}`) === '1'

  return {
    settings: null,
    profileId: readStorage(LocalStorageKeys.AI_WRITING_PROFILE_ID),
    model: readStorage(LocalStorageKeys.AI_WRITING_MODEL),
    context,
    temperature,
    maxTokens,
    memory,
    useOutline,
    useRelations
  }
}

/** 把输入中的 @名称 拼成设定参考资料块 */
function buildQuickPlotReferenceBlock(
  prompt: string,
  lore: LoreFile | undefined,
  typeLabels: Map<string, string>
): string {
  const entities = lore?.entities ?? []
  const matched = entities.filter((entity) =>
    [entity.name, ...(entity.aliases ?? [])]
      .filter(Boolean)
      .some((name) => prompt.includes(`@${name}`))
  )
  if (matched.length === 0) return ''

  const references: AIWritingReference[] = matched.map((entity: LoreEntity) => {
    const lines = [`${entity.name}（${typeLabels.get(entity.type) ?? entity.type ?? '未分类'}）`]
    if (entity.aliases?.length) lines.push(`别名：${entity.aliases.join('、')}`)
    if (entity.summary?.trim()) lines.push(`简介：${entity.summary.trim()}`)
    if (entity.description?.trim()) lines.push(`详情：${entity.description.trim()}`)
    return {
      id: `lore_${entity.id}`,
      type: 'lore',
      label: `设定 · ${entity.name}`,
      content: lines.join('\n').slice(0, AI_WRITING_MAX_LORE_REFERENCE)
    }
  })
  return buildAIWritingReferenceBlock(references)
}

/** Cmd+I 快速剧情浮层：一次性的流式剧情草稿，不写入聊天会话 */
export const QuickPlotPalette = ({
  open,
  onClose,
  bridge,
  novelPath,
  chapterTitle,
  chapterId,
  outlineContext
}: QuickPlotPaletteProps): JSX.Element | null => {
  const loreContext = useLore()
  const lore = loreContext?.lore
  const [input, setInput] = useState('')
  const [stream, setStream] = useState<QuickPlotStreamState | null>(null)
  const [snapshot, setSnapshot] = useState<EditorSelectionSnapshot | null>(null)
  const [config, setConfig] = useState<QuickPlotConfig>(() => loadQuickPlotConfig(novelPath))
  const activeRequestIdRef = useRef<string | null>(null)
  const streamRef = useRef<QuickPlotStreamState | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const resultRef = useRef<HTMLDivElement>(null)

  const loreTypeLabels = useMemo(() => {
    const map = new Map<string, string>()
    for (const type of lore?.types ?? []) map.set(type.key, type.label || type.key)
    return map
  }, [lore])

  const setStreamState = useCallback((next: QuickPlotStreamState | null): void => {
    streamRef.current = next
    setStream(next)
  }, [])

  // 点击「停止」：取消流并保留已生成的半截草稿，避免卡在生成中
  const stopGeneration = useCallback((): void => {
    const requestId = activeRequestIdRef.current
    if (!requestId) return
    void window.api.cancelWritingStream(requestId)
    const session = stopQuickPlotSession({
      requestId,
      state: streamRef.current ?? { text: '', status: 'streaming' }
    })
    activeRequestIdRef.current = session.requestId
    setStreamState(session.state)
  }, [setStreamState])

  const cancelActive = useCallback((): void => {
    const requestId = activeRequestIdRef.current
    activeRequestIdRef.current = null
    if (requestId) void window.api.cancelWritingStream(requestId)
  }, [])

  const handleClose = useCallback((): void => {
    cancelActive()
    onClose()
  }, [cancelActive, onClose])

  // 打开时先抓取正文选区与上下文，焦点进入输入框后仍保留生成所需快照
  useEffect(() => {
    if (!open) {
      cancelActive()
      return
    }

    setSnapshot(bridge.getSelectionSnapshot(AI_WRITING_MAX_CONTEXT_LENGTH))
    setInput('')
    setStreamState(null)
    setConfig(loadQuickPlotConfig(novelPath))
    requestAnimationFrame(() => inputRef.current?.focus())

    let cancelled = false
    void window.api
      .getLoreAISettings()
      .then((settings) => {
        if (!cancelled) setConfig((prev) => ({ ...prev, settings }))
      })
      .catch((error) => {
        console.error('读取 AI 服务配置失败', error)
      })

    return () => {
      cancelled = true
      cancelActive()
    }
  }, [open, bridge, novelPath, cancelActive, setStreamState])

  // 订阅流式事件：先校验 requestId，终止事件只清空当前请求的 id
  useEffect(() => {
    return window.api.onWritingStreamEvent((event) => {
      const activeRequestId = activeRequestIdRef.current
      if (!activeRequestId) return
      const session = consumeQuickPlotStreamEvent(
        { requestId: activeRequestId, state: streamRef.current ?? { text: '', status: 'streaming' } },
        event
      )
      activeRequestIdRef.current = session.requestId
      if (session.state !== streamRef.current) setStreamState(session.state)
    })
  }, [setStreamState])

  // 结果流式增长时自动滚到底部
  useEffect(() => {
    const element = resultRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [stream?.text])

  const handleGenerate = async (): Promise<void> => {
    const prompt = input.trim()
    if (!prompt || activeRequestIdRef.current) return

    const target = resolveQuickPlotTarget(config.settings, config.profileId, config.model)
    if (!target) {
      message.warning('请先在 AI 配置中添加一个服务')
      return
    }

    const currentSnapshot =
      snapshot ??
      bridge.getSelectionSnapshot(AI_WRITING_MAX_CONTEXT_LENGTH) ?? {
        hasSelection: false,
        selectionText: '',
        before: '',
        after: ''
      }
    const requestId = `qp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const request = buildQuickPlotRequest({
      requestId,
      prompt,
      profile: target.profile,
      model: target.model,
      snapshot: currentSnapshot,
      context: config.context,
      temperature: config.temperature,
      maxTokens: config.maxTokens,
      referenceBlock: buildQuickPlotReferenceBlock(prompt, lore, loreTypeLabels),
      memory: config.memory,
      chapterTitle,
      chapterId,
      novelPath,
      workspacePath: loreContext?.workspacePath || novelPath,
      outlineContext,
      useOutline: config.useOutline,
      useRelations: config.useRelations
    })

    activeRequestIdRef.current = requestId
    setStreamState({ text: '', status: 'streaming' })
    try {
      const result = await window.api.startWritingStream(request)
      if (!result.success && activeRequestIdRef.current === requestId) {
        activeRequestIdRef.current = null
        setStreamState({ text: '', status: 'error', error: result.error || 'AI 写作失败' })
      }
    } catch (error) {
      if (activeRequestIdRef.current === requestId) {
        activeRequestIdRef.current = null
        setStreamState({
          text: '',
          status: 'error',
          error: error instanceof Error ? error.message : 'AI 写作失败'
        })
      }
    }
  }

  const applyResult = (mode: 'insert' | 'replace'): void => {
    const text = stream?.text.trim()
    if (!text) return
    if (mode === 'replace') {
      bridge.replaceSelection(text)
    } else if (!bridge.insertText(text)) {
      message.warning('正文编辑器尚未就绪')
      return
    }
    bridge.focus()
    onClose()
  }

  const handleCopy = async (): Promise<void> => {
    if (!stream?.text) return
    try {
      await navigator.clipboard.writeText(stream.text)
      message.success('已复制')
    } catch {
      message.error('复制失败')
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      handleClose()
      return
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      if (stream?.status !== 'streaming') void handleGenerate()
    }
  }

  if (!open) return null

  const streaming = stream?.status === 'streaming'
  const hasText = Boolean(stream?.text.trim())

  return (
    <div
      role='dialog'
      aria-modal='true'
      aria-label='快速写剧情'
      className='fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh]'
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleClose()
      }}
    >
      <div className='w-[min(92vw,680px)] max-w-2xl overflow-hidden rounded-xl border border-base-300 bg-base-100 shadow-2xl'>
        <div className='flex items-center justify-between border-b border-base-300 px-4 py-2.5 text-sm'>
          <span className='min-w-0 truncate font-medium'>快速写剧情 · {chapterTitle}</span>
          <span className='shrink-0 text-xs text-base-content/50'>Esc 关闭</span>
        </div>

        <div className='p-4'>
          <textarea
            ref={inputRef}
            aria-label='剧情要求'
            rows={3}
            maxLength={AI_WRITING_MAX_INPUT_LENGTH}
            value={input}
            placeholder='输入剧情要求，例如「张三雨夜潜入藏经阁，被守卫发现」；输入 @ 引用设定'
            className='textarea textarea-bordered w-full resize-none'
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleKeyDown}
          />

          <div className='mt-2 flex items-center justify-between gap-2'>
            <span className='text-[11px] text-base-content/50'>
              Enter 生成 · Shift+Enter 换行 · @设定
            </span>
            {streaming ? (
              <button type='button' className='btn btn-error btn-sm' onClick={stopGeneration}>
                停止
              </button>
            ) : (
              <button
                type='button'
                className='btn btn-primary btn-sm'
                disabled={!input.trim()}
                onClick={() => void handleGenerate()}
              >
                生成
              </button>
            )}
          </div>

          {stream && (
            <div className='mt-3 border-t border-base-300 pt-3'>
              {stream.error && (
                <div className='mb-2 text-xs text-error'>{stream.error}</div>
              )}
              {hasText ? (
                <div
                  ref={resultRef}
                  className='max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg bg-base-200 p-3 text-sm leading-7'
                >
                  {stream.text}
                  {streaming && <span className='ml-0.5 animate-pulse text-primary'>▍</span>}
                </div>
              ) : (
                !stream.error && (
                  <div className='text-xs text-base-content/50'>
                    {streaming ? '正在按剧情要求生成…' : '没有生成内容，可修改要求后重试'}
                  </div>
                )
              )}

              {!streaming && (
                <div className='mt-2 flex flex-wrap items-center justify-end gap-1.5'>
                  <button
                    type='button'
                    className='btn btn-ghost btn-xs'
                    onClick={() => void handleGenerate()}
                  >
                    重新生成
                  </button>
                  <button
                    type='button'
                    className='btn btn-ghost btn-xs'
                    disabled={!hasText}
                    onClick={() => void handleCopy()}
                  >
                    复制
                  </button>
                  {snapshot?.hasSelection && (
                    <button
                      type='button'
                      className='btn btn-sm'
                      disabled={!hasText}
                      onClick={() => applyResult('replace')}
                    >
                      替换选区
                    </button>
                  )}
                  <button
                    type='button'
                    className='btn btn-primary btn-sm'
                    disabled={!hasText}
                    onClick={() => applyResult('insert')}
                  >
                    插入光标
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
