import { Prec, StateEffect, StateField, type Extension } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  keymap,
  type DecorationSet,
  type ViewUpdate
} from '@codemirror/view'
import { LocalStorageKeys } from '../utils/LocalStorageKeys'

/** 停止输入后触发续写建议的等待时间（毫秒） */
const HINT_DELAY = 1500
/** 触发建议所需的最少上文字符数 */
const MIN_CONTEXT_LENGTH = 20
/** 单条建议的最大长度 */
const MAX_HINT_LENGTH = 80
/** 请求时携带的上文窗口长度 */
const CONTEXT_WINDOW = 600
/** 两次请求之间的最小间隔（毫秒），避免连续停顿频繁消耗 token */
const MIN_REQUEST_INTERVAL = 3000
/** 请求超时时间（毫秒） */
const REQUEST_TIMEOUT = 20000
/** 自定义系统提示词的最大长度 */
const MAX_SYSTEM_PROMPT_LENGTH = 4000

/** 行内 AI 续写建议的默认系统提示词 */
export const DEFAULT_AI_INLINE_HINT_SYSTEM_PROMPT = `你是小说写作助手，正在协助作者续写正文。
请延续当前章节的人称、时态、语气与叙事节奏，自然衔接光标前的文字。
只输出可以直接接在光标后的续写内容，不要解释，不要标题，不要引号或 Markdown 标记。`

/** 把自定义提示词限制在允许长度内；为空时回退默认 */
function resolveSystemPrompt(custom?: string): string {
  const value = custom?.trim().slice(0, MAX_SYSTEM_PROMPT_LENGTH)
  return value || DEFAULT_AI_INLINE_HINT_SYSTEM_PROMPT
}

/** 当前展示的续写建议 */
interface AIHintValue {
  /** 建议插入的位置（光标） */
  from: number
  /** 建议文本 */
  text: string
}

/** 设置或清除建议 */
const setHintEffect = StateEffect.define<AIHintValue | null>()

/** 请求立即生成一次建议（状态栏图标点击重试） */
const requestHintEffect = StateEffect.define<null>()

/** 部分接受建议时阻止触发器把插入误判为新输入 */
const partialAcceptEffect = StateEffect.define<null>()

/** 灰色建议文本组件 */
class AIHintWidget extends WidgetType {
  constructor(readonly text: string) {
    super()
  }

  eq(other: AIHintWidget): boolean {
    return other.text === this.text
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('span')
    wrap.className = 'cm-ai-hint'
    wrap.style.cssText = 'color:#a3a3a3;user-select:none'
    wrap.textContent = this.text

    const tip = document.createElement('span')
    const partialKey =
      getAIHintPartialAcceptKey(navigator.platform) === 'Alt-ArrowRight' ? 'Option+→' : 'Ctrl+→'
    tip.textContent = `${partialKey} 逐词接受 · Tab 全部接受 · Esc 忽略`
    tip.style.cssText = 'margin-left:8px;font-size:11px;color:#c0c0c0'
    wrap.append(tip)
    return wrap
  }

  ignoreEvent(): boolean {
    return true
  }
}

/**
 * 建议状态字段：文档或选区变化时自动清除，避免建议停留在过期位置。
 */
const hintField = StateField.define<AIHintValue | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setHintEffect)) return effect.value
    }
    if (transaction.docChanged || transaction.selection) return null
    return value
  },
  provide: (field) =>
    EditorView.decorations.from(field, (value): DecorationSet => {
      if (!value) return Decoration.none
      return Decoration.set([
        Decoration.widget({ widget: new AIHintWidget(value.text), side: 1 }).range(value.from)
      ])
    })
})

/** 读取生成参数中的温度，非法值回退默认 */
function readTemperature(): number {
  try {
    const raw = localStorage.getItem(LocalStorageKeys.AI_WRITING_GENERATION)
    if (!raw) return 0.8
    const parsed = JSON.parse(raw) as { temperature?: unknown }
    return typeof parsed.temperature === 'number' && Number.isFinite(parsed.temperature)
      ? Math.min(2, Math.max(0, parsed.temperature))
      : 0.8
  } catch {
    return 0.8
  }
}

/** 从模型输出中取出适合作为单行建议的文本 */
function pickHint(raw: string): string | null {
  const firstLine = raw
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0)
  if (!firstLine) return null
  return firstLine.slice(0, MAX_HINT_LENGTH)
}

/** 拆出下一个词段及相邻标点；仅有符号时按 grapheme 前进一步 */
export function splitNextHintWord(text: string): { accepted: string; remainder: string } {
  if (!text) return { accepted: '', remainder: '' }

  const segments = Array.from(new Intl.Segmenter('zh', { granularity: 'word' }).segment(text))
  const wordIndex = segments.findIndex((segment) => segment.isWordLike)
  let end: number

  if (wordIndex < 0) {
    const firstGrapheme = new Intl.Segmenter('zh', { granularity: 'grapheme' })
      .segment(text)
      [Symbol.iterator]()
      .next().value
    end = firstGrapheme ? firstGrapheme.index + firstGrapheme.segment.length : text.length
  } else {
    const firstWord = segments[wordIndex]
    end = firstWord.index + firstWord.segment.length
    for (const segment of segments.slice(wordIndex + 1)) {
      if (segment.isWordLike || !/^\p{P}+$/u.test(segment.segment)) break
      end = segment.index + segment.segment.length
    }
  }

  return { accepted: text.slice(0, end), remainder: text.slice(end) }
}

/** 按操作系统选择接受下一个词的快捷键 */
export function getAIHintPartialAcceptKey(platform: string): 'Alt-ArrowRight' | 'Ctrl-ArrowRight' {
  return /Mac|iPhone|iPad/i.test(platform) ? 'Alt-ArrowRight' : 'Ctrl-ArrowRight'
}

/**
 * 请求一次行内续写建议。
 * 结果通过流事件收集，超时或取消时返回 null。
 */
async function requestContinuation(
  before: string,
  systemPrompt: string,
  onRequestId: (requestId: string) => void,
  selection: { profileId?: string; model?: string } = {}
): Promise<string | null> {
  const requestId = `hint_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  onRequestId(requestId)

  // 独立配置优先；未配置服务时沿用 AI 写作面板的选择
  const configuredProfileId = selection.profileId?.trim()
  const configuredModel = selection.model?.trim()
  const profileId =
    configuredProfileId || localStorage.getItem(LocalStorageKeys.AI_WRITING_PROFILE_ID) || undefined
  // 指定了服务但没指定模型时使用该服务的默认模型，避免串用其他服务的模型名
  const model = configuredProfileId
    ? configuredModel || undefined
    : configuredModel || localStorage.getItem(LocalStorageKeys.AI_WRITING_MODEL) || undefined

  return new Promise<string | null>((resolve) => {
    let settled = false
    let collected = ''

    const finish = (value: string | null): void => {
      if (settled) return
      settled = true
      window.clearTimeout(timeout)
      unsubscribe()
      resolve(value)
    }

    const unsubscribe = window.api.onWritingStreamEvent((event) => {
      if (event.requestId !== requestId) return
      if (event.type === 'delta') {
        collected += event.delta
      } else if (event.type === 'done') {
        finish(pickHint(collected || event.text))
      } else {
        // stopped / error 均视为没有建议
        finish(null)
      }
    })

    const timeout = window.setTimeout(() => {
      void window.api.cancelWritingStream(requestId)
      finish(null)
    }, REQUEST_TIMEOUT)

    void window.api
      .startWritingStream({
        requestId,
        messages: [
          {
            role: 'user',
            content: '请根据上下文自然续写一小段正文，只输出续写内容，不要解释，不要换行。'
          }
        ],
        selection: '',
        before,
        after: '',
        mode: 'continue',
        // 行内建议使用可编辑的系统提示词，未自定义时使用内置默认
        systemPrompt: resolveSystemPrompt(systemPrompt),
        profileId,
        model,
        temperature: readTemperature(),
        maxTokens: 120
      })
      .then((result) => {
        if (!result.success) finish(null)
      })
      .catch(() => finish(null))
  })
}

/**
 * 行内 AI 续写建议扩展。
 * 开关关闭时由外部直接不挂载；开关打开后停顿 1.5 秒自动请求。
 */
export function createAIInlineHintExtension(options: {
  /** 读取开关状态，便于运行中动态判断 */
  isEnabled: () => boolean
  /** 读取当前自定义系统提示词；返回空字符串时使用内置默认 */
  getSystemPrompt?: () => string
  /** 读取行内提示独立的服务与模型选择；未设置时回退到 AI 写作面板 */
  getProfileSelection?: () => { profileId?: string; model?: string }
  /** 生成状态变化：用于在外层状态栏显示转圈图标 */
  onBusyChange?: (busy: boolean) => void
}): Extension {
  const triggerPlugin = ViewPlugin.fromClass(
    class {
      /** 防抖定时器 */
      private timer: number | null = null
      /** 当前请求 id，用于取消 */
      private activeRequestId: string | null = null
      /** 轮次编号：每次输入都会递增，用于丢弃过期请求的结果 */
      private generation = 0
      /** 上一次请求的开始时间，用于限制请求频率 */
      private lastRequestAt = 0
      /** 是否正在请求模型；仅在状态变化时通知外层 */
      private busy = false

      constructor(readonly view: EditorView) {}

      /** 更新忙碌状态，避免重复回调 */
      private setBusy(busy: boolean): void {
        if (this.busy === busy) return
        this.busy = busy
        options.onBusyChange?.(busy)
      }

      update(update: ViewUpdate): void {
        const isPartialAccept = update.transactions.some((transaction) =>
          transaction.effects.some((effect) => effect.is(partialAcceptEffect))
        )
        if (isPartialAccept) return

        const userChanged = update.docChanged || update.selectionSet
        // 状态栏图标点击会派发 requestHintEffect，此时即使没有输入也要重试
        const wantsHint = update.transactions.some((transaction) =>
          transaction.effects.some((effect) => effect.is(requestHintEffect))
        )
        if (!userChanged && !wantsHint) return

        // 正在请求时忽略手动重试，避免重复消耗
        if (wantsHint && this.busy) return

        // 任何输入或光标变化都取消待执行/进行中的请求
        this.cancel()
        if (!options.isEnabled()) return

        const selection = update.state.selection.main
        if (!selection.empty || selection.head < MIN_CONTEXT_LENGTH) return
        // 输入法组合期间不触发，避免打断中文输入
        if (update.view.composing) return

        const generation = this.generation
        // 手动重试跳过停顿与频率限制，立即发起请求
        if (wantsHint) this.lastRequestAt = 0
        this.timer = window.setTimeout(
          () => {
            this.timer = null
            void this.fire(generation)
          },
          wantsHint ? 0 : HINT_DELAY
        )
      }

      /** 取消定时器与进行中的请求 */
      private cancel(): void {
        if (this.timer !== null) {
          window.clearTimeout(this.timer)
          this.timer = null
        }
        // 递增轮次，让等待中或已发出的旧请求结果失效
        this.generation += 1
        if (this.activeRequestId) {
          void window.api.cancelWritingStream(this.activeRequestId)
          this.activeRequestId = null
        }
        // 取消请求后立即结束忙碌状态，避免状态栏一直转圈
        this.setBusy(false)
      }

      /** 发起请求并在光标处展示建议 */
      private async fire(generation: number): Promise<void> {
        if (generation !== this.generation) return
        const view = this.view
        const selection = view.state.selection.main
        if (!selection.empty || selection.head < MIN_CONTEXT_LENGTH) return

        // 距离上次请求不足最小间隔时先等待；等待期间用户继续输入会取消本轮
        const wait = MIN_REQUEST_INTERVAL - (Date.now() - this.lastRequestAt)
        if (wait > 0) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, wait))
          if (generation !== this.generation) return
        }

        const cursor = selection.head
        const before = view.state.sliceDoc(Math.max(0, cursor - CONTEXT_WINDOW), cursor)
        this.lastRequestAt = Date.now()
        this.setBusy(true)
        const text = await requestContinuation(
          before,
          resolveSystemPrompt(options.getSystemPrompt?.()),
          (requestId) => {
            this.activeRequestId = requestId
          },
          options.getProfileSelection?.() ?? {}
        )
        this.activeRequestId = null
        this.setBusy(false)

        if (!text || generation !== this.generation) return
        const current = view.state.selection.main
        // 光标已移动或产生选区时丢弃建议
        if (!current.empty || current.head !== cursor) return
        view.dispatch({ effects: setHintEffect.of({ from: cursor, text }) })
      }

      destroy(): void {
        this.cancel()
      }
    }
  )

  /** 读取当前建议（没有时返回 undefined） */
  const readHint = (view: EditorView): AIHintValue | undefined =>
    view.state.field(hintField, false) ?? undefined

  /** Tab 接受建议 */
  const acceptHint = (view: EditorView): boolean => {
    const hint = readHint(view)
    if (!hint) return false
    view.dispatch({
      changes: { from: hint.from, to: hint.from, insert: hint.text },
      selection: { anchor: hint.from + hint.text.length },
      effects: setHintEffect.of(null)
    })
    return true
  }

  /** 接受下一个词段，并保留建议余文 */
  const acceptNextHintWord = (view: EditorView): boolean => {
    const hint = readHint(view)
    if (!hint) return false
    const { accepted, remainder } = splitNextHintWord(hint.text)
    if (!accepted) return false
    const nextFrom = hint.from + accepted.length
    view.dispatch({
      changes: { from: hint.from, to: hint.from, insert: accepted },
      selection: { anchor: nextFrom },
      effects: [
        setHintEffect.of(remainder ? { from: nextFrom, text: remainder } : null),
        partialAcceptEffect.of(null)
      ]
    })
    return true
  }

  /** Esc 忽略建议 */
  const dismissHint = (view: EditorView): boolean => {
    if (!readHint(view)) return false
    view.dispatch({ effects: setHintEffect.of(null) })
    return true
  }

  return [
    hintField,
    triggerPlugin,
    // 优先级高于默认 Tab/Esc 绑定，但只在存在建议时拦截
    Prec.high(
      keymap.of([
        { key: getAIHintPartialAcceptKey(navigator.platform), run: acceptNextHintWord },
        { key: 'Tab', run: acceptHint },
        { key: 'Escape', run: dismissHint }
      ])
    )
  ]
}

/**
 * 从外部请求一次行内建议：清除旧建议并立即发起请求。
 * 供状态栏图标点击重试使用；开关关闭时不会生效。
 */
export function retryAIHint(view: EditorView): void {
  view.dispatch({
    effects: [setHintEffect.of(null), requestHintEffect.of(null)]
  })
}
