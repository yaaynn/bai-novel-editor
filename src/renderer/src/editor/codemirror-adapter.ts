/**
 * CodeMirror 6 的桥接适配器。
 * 把 EditorView 的偏移量操作包装成 EditorBridge 需要的语义接口。
 */
import type { EditorView } from '@codemirror/view'
import type { EditorBridgeAdapter, EditorSelectionSnapshot } from './editor-bridge'

/** 默认上下文长度：AI 写作取光标前后约 1200 字 */
const DEFAULT_CONTEXT_LENGTH = 1200

/**
 * 创建 CodeMirror 适配器。
 * getView 返回当前 EditorView；组件卸载后返回 null，所有操作安全降级。
 */
export function createCodeMirrorBridgeAdapter(
  getView: () => EditorView | null
): EditorBridgeAdapter {
  return {
    /** 读取选区文本与前后文 */
    getSelectionSnapshot(
      contextLength = DEFAULT_CONTEXT_LENGTH
    ): EditorSelectionSnapshot | null {
      const view = getView()
      if (!view) return null

      const { from, to } = view.state.selection.main
      const doc = view.state.doc
      const beforeFrom = Math.max(0, from - contextLength)
      const afterTo = Math.min(doc.length, to + contextLength)

      return {
        hasSelection: to > from,
        selectionText: view.state.sliceDoc(from, to),
        before: view.state.sliceDoc(beforeFrom, from),
        after: view.state.sliceDoc(to, afterTo)
      }
    },

    /** 替换选区；没有选区时等同于在光标处插入 */
    replaceSelection(text: string): void {
      const view = getView()
      if (!view) return
      const { from, to } = view.state.selection.main
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
        scrollIntoView: true
      })
      view.focus()
    },

    /** 在当前光标处插入，不改动已有选区文本 */
    insertText(text: string): void {
      const view = getView()
      if (!view) return
      const cursor = view.state.selection.main.head
      view.dispatch({
        changes: { from: cursor, insert: text },
        selection: { anchor: cursor + text.length },
        scrollIntoView: true
      })
      view.focus()
    },

    focus(): void {
      getView()?.focus()
    }
  }
}
