import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type JSX
} from 'react'
import { EditorState, RangeSetBuilder, type Extension } from '@codemirror/state'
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

interface CodeMirrorNovelEditorProps {
  /** 章节正文（Markdown） */
  value: string
  /** 正文变化时回调，交给外层维护未保存状态与自动保存 */
  onChange: (value: string) => void
  /** 编辑器桥接对象：把选区与插入操作暴露给 AI 写作等上层功能 */
  bridge: EditorBridge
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
}

/**
 * 阅读与写作主题：白底、宽内边距、较松行距。
 * 不显示行号，尽量接近写作软件而不是代码编辑器。
 */
const writingTheme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: '16px',
    color: '#334155',
    backgroundColor: '#ffffff'
  },
  '.cm-scroller': {
    overflow: 'auto',
    lineHeight: '1.9',
    fontFamily: 'inherit'
  },
  '.cm-content': {
    padding: '40px 56px 120px',
    caretColor: '#4f46e5'
  },
  '.cm-line': {
    padding: '0 2px'
  },
  '&.cm-focused': {
    outline: 'none'
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: '#4f46e5',
    borderLeftWidth: '2px'
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: '#dbeafe'
  },
  '.cm-placeholder': {
    color: '#cbd5e1'
  },
  /* Markdown 标记淡化：标题的 #、粗体的 ** 等不再和正文抢视觉 */
  '.cm-md-mark': {
    color: '#cbd5e1',
    fontWeight: '400'
  },
  '.cm-panels': {
    backgroundColor: '#f8fafc',
    color: '#334155'
  },
  '.cm-searchMatch': {
    backgroundColor: '#fef08a'
  }
})

/**
 * Markdown 语法高亮：标题、粗体、斜体、链接等直接呈现排版效果，
 * 保留 Markdown 标记，方便后续接入行内 AI 建议。
 */
const markdownHighlight = HighlightStyle.define([
  { tag: tags.heading1, fontSize: '1.7em', fontWeight: '700', color: '#0f172a' },
  { tag: tags.heading2, fontSize: '1.4em', fontWeight: '700', color: '#0f172a' },
  { tag: tags.heading3, fontSize: '1.18em', fontWeight: '600', color: '#1e293b' },
  { tag: tags.strong, fontWeight: '700', color: '#0f172a' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.link, color: '#2563eb', textDecoration: 'underline' },
  { tag: tags.url, color: '#64748b' },
  { tag: tags.monospace, fontFamily: 'monospace', backgroundColor: '#f1f5f9' },
  { tag: tags.quote, color: '#64748b', fontStyle: 'italic' }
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

/**
 * CodeMirror 6 小说编辑器（试验版）。
 * 仅负责 Markdown 文本编辑与基础排版，不包含设定高亮、自动完成和 AI 功能。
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
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          onChangeRef.current(update.state.doc.toString())
        }
      })
    ]

    const view = new EditorView({
      state: EditorState.create({ doc: valueRef.current, extensions }),
      parent: host
    })
    viewRef.current = view

    // 挂载桥接适配器：上层通过 EditorBridge 读取选区/插入文本
    const adapter = createCodeMirrorBridgeAdapter(() => viewRef.current)
    props.bridge.attachAdapter(adapter)

    return () => {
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
      insertMarkdown
    }),
    []
  )

  return <div ref={hostRef} className='h-full w-full' data-codemirror-root />
})

CodeMirrorNovelEditor.displayName = 'CodeMirrorNovelEditor'
