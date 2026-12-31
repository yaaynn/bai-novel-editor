import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type CSSProperties,
  type JSX
} from 'react'
import { Compartment, EditorState, RangeSetBuilder, type Extension } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  drawSelection,
  dropCursor,
  keymap,
  placeholder,
  type DecorationSet,
  type ViewUpdate
} from '@codemirror/view'
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo,
  undo
} from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import {
  HighlightStyle,
  bracketMatching,
  indentOnInput,
  syntaxHighlighting,
  syntaxTree
} from '@codemirror/language'
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import { tags } from '@lezer/highlight'
import { createCodeMirrorBridgeAdapter } from '../editor/codemirror-adapter'
import type { EditorBridge } from '../editor/editor-bridge'
import type { LoreEntity, LoreType } from '../../../utils/lore'
import {
  createLoreAutocompleteExtension,
  createLoreHighlightExtension,
  type LoreAssistData
} from '../editor/lore-assist'
import { createAIInlineHintExtension, retryAIHint } from '../editor/ai-inline-hint'
import type { EditorContextMenuPayload } from '../../../utils/editor-context-menu'

interface CodeMirrorNovelEditorProps {
  /** 章节正文（Markdown） */
  value: string
  /** 正文变化时回调，交给外层维护未保存状态与自动保存 */
  onChange: (value: string) => void
  /** 编辑器桥接对象：把选区与插入操作暴露给 AI 写作等上层功能 */
  bridge: EditorBridge
  /** 设定条目：用于名称高亮、悬停卡片与自动完成 */
  loreEntities?: LoreEntity[]
  /** 设定类型：用于悬停卡片显示分类 */
  loreTypes?: LoreType[]
  /** 工作区根路径：用于加载设定头像 */
  workspacePath?: string
  /** 是否开启设定名称高亮与悬停卡片 */
  loreHintsEnabled?: boolean
  /** 是否开启设定名称自动完成 */
  loreAutocompleteEnabled?: boolean
  /** 是否开启行内 AI 续写建议 */
  aiHintEnabled?: boolean
  /** 自定义行内续写系统提示词；空字符串使用内置默认 */
  aiHintSystemPrompt?: string
  /** 行内提示独立使用的 AI 服务配置 id；空字符串表示跟随 AI 写作面板 */
  aiHintProfileId?: string
  /** 行内提示独立使用的模型；空字符串表示使用所选服务的默认模型 */
  aiHintModel?: string
  /** 编辑器右键菜单：把当前选区交给外层决定菜单行为 */
  onContextMenu?: (payload: EditorContextMenuPayload) => void
  /** 正文行距：来自用户设置，通过 CSS 变量实时生效 */
  lineHeight?: number
  /** 打开设定详情：悬停卡片里的“查看详情”按钮触发 */
  onOpenLoreDetail?: (entity: LoreEntity) => void
  /** AI 行内建议的生成状态变化：用于在状态栏显示转圈图标 */
  onAIHintBusyChange?: (busy: boolean) => void
}

/** 暴露给工具栏/后续 AI 续写使用的编辑器命令 */
export interface CodeMirrorNovelEditorHandle {
  focus: () => void
  undo: () => void
  redo: () => void
  /** 用标记包裹选区，例如粗体、斜体、删除线 */
  wrapSelection: (before: string, after?: string, placeholderText?: string) => void
  /** 设置标题级别（1-3），会替换已有的标题标记 */
  setHeading: (level: number) => void
  /** 切换行前缀，例如引用、无序列表、有序列表 */
  toggleLinePrefix: (prefix: string) => void
  /** 插入 Markdown 链接，选中文本作为链接文字 */
  insertLink: () => void
  /** 在光标处插入文本（供后续 AI 续写使用） */
  insertMarkdown: (text: string) => void
  /** 立即请求一次 AI 行内建议（状态栏图标点击重试） */
  requestAIHint: () => void
}

/**
 * 阅读与写作主题：白底、宽内边距、较松行距。
 * 不显示行号，尽量接近写作软件而不是代码编辑器。
 */
const writingTheme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: '16px',
    // 使用 DaisyUI 主题变量，切换明暗时编辑器自动跟随
    color: 'var(--color-base-content)',
    backgroundColor: 'var(--color-base-100)'
  },
  '.cm-scroller': {
    overflow: 'auto',
    // 行距由外层设置，缺省 2.1
    lineHeight: 'var(--novel-line-height, 2.1)',
    // !important 必须保留：否则全局 * { font-family … !important } 会把它压回界面字体
    fontFamily: 'var(--novel-font-family, inherit) !important',
    backgroundColor: 'var(--color-base-100)'
  },
  '.cm-content': {
    padding: '40px 56px 120px',
    caretColor: 'var(--color-primary)'
  },
  '.cm-line': {
    padding: '0 2px'
  },
  '&.cm-focused': {
    outline: 'none'
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--color-primary)',
    borderLeftWidth: '2px'
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'color-mix(in oklab, var(--color-primary) 22%, transparent)'
  },
  '.cm-placeholder': {
    color: 'color-mix(in oklab, var(--color-base-content) 35%, transparent)'
  },
  /* Markdown 标记淡化：标题的 #、粗体的 ** 等不再和正文抢视觉 */
  '.cm-md-mark': {
    color: 'color-mix(in oklab, var(--color-base-content) 30%, transparent)',
    fontWeight: '400'
  },
  '.cm-panels': {
    backgroundColor: 'var(--color-base-200)',
    color: 'var(--color-base-content)'
  },
  '.cm-searchMatch': {
    backgroundColor: 'color-mix(in oklab, var(--color-warning) 35%, transparent)'
  }
})

/**
 * Markdown 语法高亮：标题、粗体、斜体、链接等直接呈现排版效果，
 * 保留 Markdown 标记，方便后续接入行内 AI 建议。
 * 颜色全部使用主题变量，深色模式下自动切换为浅色文字。
 */
const markdownHighlight = HighlightStyle.define([
  { tag: tags.heading1, fontSize: '1.7em', fontWeight: '700', color: 'var(--color-base-content)' },
  { tag: tags.heading2, fontSize: '1.4em', fontWeight: '700', color: 'var(--color-base-content)' },
  { tag: tags.heading3, fontSize: '1.18em', fontWeight: '600', color: 'var(--color-base-content)' },
  { tag: tags.strong, fontWeight: '700', color: 'var(--color-base-content)' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.link, color: 'var(--color-primary)', textDecoration: 'underline' },
  {
    tag: tags.url,
    color: 'color-mix(in oklab, var(--color-base-content) 60%, transparent)'
  },
  {
    tag: tags.monospace,
    fontFamily: 'monospace',
    backgroundColor: 'var(--color-base-200)'
  },
  {
    tag: tags.quote,
    color: 'color-mix(in oklab, var(--color-base-content) 60%, transparent)',
    fontStyle: 'italic'
  }
])

/** Markdown 标记对应的语法节点名 */
const MARK_NODE_NAMES = new Set([
  'HeaderMark',
  'EmphasisMark',
  'StrikethroughMark',
  'LinkMark',
  'QuoteMark',
  'ListMark',
  'CodeMark'
])

const markDecoration = Decoration.mark({ class: 'cm-md-mark' })

/** 为当前视口内的 Markdown 标记生成淡化装饰 */
function buildMarkDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const { from, to } = view.viewport
  syntaxTree(view.state).iterate({
    from,
    to,
    enter: (node) => {
      if (MARK_NODE_NAMES.has(node.name)) {
        builder.add(node.from, node.to, markDecoration)
      }
    }
  })
  return builder.finish()
}

/** 标记淡化插件：文档或视口变化时重新计算 */
const markdownMarkerPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet

    constructor(view: EditorView) {
      this.decorations = buildMarkDecorations(view)
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildMarkDecorations(update.view)
      }
    }
  },
  { decorations: (plugin) => plugin.decorations }
)

/** 写作辅助的可动态重配置隔间：切换开关或设定数据变化时热更新 */
const loreHighlightCompartment = new Compartment()
const loreAutocompleteCompartment = new Compartment()
const aiHintCompartment = new Compartment()

/**
 * CodeMirror 6 小说编辑器。
 * 负责 Markdown 文本编辑与基础排版，并按开关挂载设定高亮、自动完成与行内 AI 建议。
 */
export const CodeMirrorNovelEditor = forwardRef<
  CodeMirrorNovelEditorHandle,
  CodeMirrorNovelEditorProps
>((props, ref): JSX.Element => {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  // 回调放入 ref，避免父组件重渲染时重建编辑器
  const onChangeRef = useRef(props.onChange)
  onChangeRef.current = props.onChange
  const valueRef = useRef(props.value)
  valueRef.current = props.value
  // 设定数据与开关放入 ref，供编辑器扩展在运行中读取最新值
  const loreDataRef = useRef<LoreAssistData>({ entities: [], types: [], workspacePath: '' })
  loreDataRef.current = {
    entities: props.loreEntities ?? [],
    types: props.loreTypes ?? [],
    workspacePath: props.workspacePath ?? ''
  }
  const getLoreData = (): LoreAssistData => loreDataRef.current
  // 详情回调放入 ref，避免父组件重渲染时重建扩展
  const onOpenLoreDetailRef = useRef(props.onOpenLoreDetail)
  onOpenLoreDetailRef.current = props.onOpenLoreDetail
  const handleOpenLoreDetail = (entity: LoreEntity): void => {
    onOpenLoreDetailRef.current?.(entity)
  }
  const aiHintEnabledRef = useRef(props.aiHintEnabled === true)
  aiHintEnabledRef.current = props.aiHintEnabled === true
  // 自定义提示词同样放入 ref，修改后下一次请求立即生效
  const aiHintPromptRef = useRef(props.aiHintSystemPrompt ?? '')
  aiHintPromptRef.current = props.aiHintSystemPrompt ?? ''
  // 行内提示独立的服务与模型配置：放入 ref，切换后无需重建编辑器
  const aiHintProfileIdRef = useRef(props.aiHintProfileId ?? '')
  aiHintProfileIdRef.current = props.aiHintProfileId ?? ''
  const aiHintModelRef = useRef(props.aiHintModel ?? '')
  aiHintModelRef.current = props.aiHintModel ?? ''
  // 右键菜单回调放入 ref，避免回调变化导致编辑器重建
  const onContextMenuRef = useRef(props.onContextMenu)
  onContextMenuRef.current = props.onContextMenu
  // 忙碌状态回调放入 ref，避免父组件重渲染时重建扩展
  const aiHintBusyRef = useRef(props.onAIHintBusyChange)
  aiHintBusyRef.current = props.onAIHintBusyChange

  // 创建编辑器实例；章节切换由外层通过 key 重新挂载
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const extensions: Extension[] = [
      history(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      highlightSelectionMatches(),
      keymap.of([
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        indentWithTab
      ]),
      markdown(),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': '小说正文编辑器', spellcheck: 'false' }),
      placeholder('开始写作…'),
      writingTheme,
      syntaxHighlighting(markdownHighlight),
      markdownMarkerPlugin,
      // 写作辅助：设定高亮、自动完成与行内 AI 建议，按开关挂载
      loreHighlightCompartment.of(
        props.loreHintsEnabled
          ? createLoreHighlightExtension(getLoreData, handleOpenLoreDetail)
          : []
      ),
      loreAutocompleteCompartment.of(
        props.loreAutocompleteEnabled ? createLoreAutocompleteExtension(getLoreData) : []
      ),
      aiHintCompartment.of(
        props.aiHintEnabled
          ? createAIInlineHintExtension({
            isEnabled: () => aiHintEnabledRef.current,
            getSystemPrompt: () => aiHintPromptRef.current,
            getProfileSelection: () => ({
              profileId: aiHintProfileIdRef.current,
              model: aiHintModelRef.current
            }),
            onBusyChange: (busy) => aiHintBusyRef.current?.(busy)
          })
          : []
      ),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          onChangeRef.current(update.state.doc.toString())
        }
      }),
      EditorView.domEventHandlers({
        contextmenu: (event, view) => {
          // 阻止 Chromium 默认菜单，统一交给主进程弹出原生菜单
          event.preventDefault()
          const selection = view.state.selection.main
          const text = selection.empty
            ? ''
            : view.state.sliceDoc(selection.from, selection.to)
          onContextMenuRef.current?.({
            hasSelection: !selection.empty && text.trim().length > 0,
            text
          })
          return true
        }
      })
    ]

    const view = new EditorView({
      state: EditorState.create({ doc: valueRef.current, extensions }),
      parent: host
    })
    viewRef.current = view

    // 容器尺寸变化时重新测量编辑器：拖拽分栏、开关 AI 面板、窗口缩放都会触发。
    // 用防抖合并到尺寸稳定后（拖拽结束）再测量，避免拖拽过程中逐帧重排造成抖动。
    let measureTimer: number | null = null
    const resizeObserver = new ResizeObserver(() => {
      if (measureTimer !== null) window.clearTimeout(measureTimer)
      measureTimer = window.setTimeout(() => {
        measureTimer = null
        viewRef.current?.requestMeasure()
      }, 120)
    })
    resizeObserver.observe(host)

    // 挂载桥接适配器：上层通过 EditorBridge 读取选区/插入文本
    const adapter = createCodeMirrorBridgeAdapter(() => viewRef.current)
    props.bridge.attachAdapter(adapter)

    return () => {
      resizeObserver.disconnect()
      if (measureTimer !== null) window.clearTimeout(measureTimer)
      props.bridge.detachAdapter(adapter)
      view.destroy()
      viewRef.current = null
    }
  }, [])

  // 外部内容变化（例如后续 AI 插入、重新载入）时同步到编辑器
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const current = view.state.doc.toString()
    if (current === props.value) return
    view.dispatch({
      changes: { from: 0, to: current.length, insert: props.value }
    })
  }, [props.value])

  // 设定数据或高亮/自动完成开关变化时热更新扩展。
  // 扩展内部通过 getLoreData 读取 ref，所以数据变化只需重建索引外的插件实例。
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: [
        loreHighlightCompartment.reconfigure(
          props.loreHintsEnabled
            ? createLoreHighlightExtension(getLoreData, handleOpenLoreDetail)
            : []
        ),
        loreAutocompleteCompartment.reconfigure(
          props.loreAutocompleteEnabled ? createLoreAutocompleteExtension(getLoreData) : []
        )
      ]
    })
  }, [
    props.loreHintsEnabled,
    props.loreAutocompleteEnabled,
    props.loreEntities,
    props.loreTypes,
    props.workspacePath
  ])

  // AI 行内建议开关变化时挂载/卸载扩展；卸载会取消进行中的请求并清除建议
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: aiHintCompartment.reconfigure(
        props.aiHintEnabled
          ? createAIInlineHintExtension({
            isEnabled: () => aiHintEnabledRef.current,
            getSystemPrompt: () => aiHintPromptRef.current,
            getProfileSelection: () => ({
              profileId: aiHintProfileIdRef.current,
              model: aiHintModelRef.current
            }),
            onBusyChange: (busy) => aiHintBusyRef.current?.(busy)
          })
          : []
      )
    })
  }, [props.aiHintEnabled])

  /** 用标记包裹当前选区 */
  const wrapSelection = (
    before: string,
    after = before,
    placeholderText = '文本'
  ): void => {
    const view = viewRef.current
    if (!view) return
    const { from, to } = view.state.selection.main
    const selected = view.state.sliceDoc(from, to) || placeholderText
    const insert = `${before}${selected}${after}`
    view.dispatch({
      changes: { from, to, insert },
      selection: {
        anchor: from + before.length,
        head: from + before.length + selected.length
      }
    })
    view.focus()
  }

  /** 设置标题级别，自动清理已有标题标记 */
  const setHeading = (level: number): void => {
    const view = viewRef.current
    if (!view) return
    const prefix = `${'#'.repeat(level)} `
    const { from, to } = view.state.selection.main
    const startLine = view.state.doc.lineAt(from)
    const endLine = view.state.doc.lineAt(to)
    const changes: Array<{ from: number; to?: number; insert: string }> = []

    for (let lineNumber = startLine.number; lineNumber <= endLine.number; lineNumber++) {
      const line = view.state.doc.line(lineNumber)
      const match = /^#{1,6}\s+/.exec(line.text)
      if (match) {
        changes.push({ from: line.from, to: line.from + match[0].length, insert: prefix })
      } else {
        changes.push({ from: line.from, insert: prefix })
      }
    }

    view.dispatch({ changes })
    view.focus()
  }

  /** 切换行前缀：同一前缀再次点击时移除 */
  const toggleLinePrefix = (prefix: string): void => {
    const view = viewRef.current
    if (!view) return
    const { from, to } = view.state.selection.main
    const startLine = view.state.doc.lineAt(from)
    const endLine = view.state.doc.lineAt(to)
    const changes: Array<{ from: number; to?: number; insert: string }> = []

    for (let lineNumber = startLine.number; lineNumber <= endLine.number; lineNumber++) {
      const line = view.state.doc.line(lineNumber)
      if (line.text.startsWith(prefix)) {
        changes.push({ from: line.from, to: line.from + prefix.length, insert: '' })
      } else {
        changes.push({ from: line.from, insert: prefix })
      }
    }

    view.dispatch({ changes })
    view.focus()
  }

  /** 插入 Markdown 链接，选中文字作为链接文本 */
  const insertLink = (): void => {
    const view = viewRef.current
    if (!view) return
    const { from, to } = view.state.selection.main
    const selected = view.state.sliceDoc(from, to) || '链接文本'
    const insert = `[${selected}](url)`
    const urlStart = from + selected.length + 3
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: urlStart, head: urlStart + 3 }
    })
    view.focus()
  }

  /** 在光标处插入文本；后续 AI 续写可直接调用 */
  const insertMarkdown = (text: string): void => {
    const view = viewRef.current
    if (!view) return
    const { from, to } = view.state.selection.main
    view.dispatch({
      changes: { from, to, insert: text },
      selection: { anchor: from + text.length },
      scrollIntoView: true
    })
    view.focus()
  }

  useImperativeHandle(
    ref,
    () => ({
      focus: () => viewRef.current?.focus(),
      undo: () => {
        const view = viewRef.current
        if (view) {
          undo(view)
          view.focus()
        }
      },
      redo: () => {
        const view = viewRef.current
        if (view) {
          redo(view)
          view.focus()
        }
      },
      wrapSelection,
      setHeading,
      toggleLinePrefix,
      insertLink,
      insertMarkdown,
      requestAIHint: () => {
        const view = viewRef.current
        if (view) retryAIHint(view)
      }
    }),
    []
  )

  return (
    <div
      ref={hostRef}
      className='h-full w-full'
      data-codemirror-root
      // 行距用 CSS 变量传递，调整时无需重建编辑器
      style={{ '--novel-line-height': String(props.lineHeight ?? 2.1) } as CSSProperties}
    />
  )
})

CodeMirrorNovelEditor.displayName = 'CodeMirrorNovelEditor'
