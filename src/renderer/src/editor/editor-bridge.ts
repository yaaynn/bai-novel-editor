/**
 * 编辑器桥接层：为 AI 写作等上层功能提供与具体编辑器实现无关的语义接口。
 * 当前由 CodeMirror 适配器实现；未来更换编辑器只需新增适配器，上层无需修改。
 */

/** 选区快照：包含选中文本与光标前后的上下文 */
export interface EditorSelectionSnapshot {
  /** 是否存在真实选区（光标折叠时为 false） */
  hasSelection: boolean
  /** 选中的文本 */
  selectionText: string
  /** 选区/光标之前的上文（最多 contextLength 字） */
  before: string
  /** 选区/光标之后的下文（最多 contextLength 字） */
  after: string
}

/** 具体编辑器需要实现的适配器接口 */
export interface EditorBridgeAdapter {
  /** 读取当前选区快照；编辑器未就绪时返回 null */
  getSelectionSnapshot: (contextLength?: number) => EditorSelectionSnapshot | null
  /** 用文本替换当前选区；没有选区时在光标处插入 */
  replaceSelection: (text: string) => void
  /** 在光标处插入文本，不删除已有选区内容 */
  insertText: (text: string) => void
  /** 让编辑器获得焦点 */
  focus: () => void
}

/**
 * 桥接门面：上层（AI 写作面板等）只依赖这些语义方法。
 * 每个编辑器实例持有一个桥接对象，避免多标签页之间互相覆盖。
 */
export class EditorBridge {
  private adapter: EditorBridgeAdapter | null = null

  /** 挂载适配器（编辑器创建时调用） */
  attachAdapter(adapter: EditorBridgeAdapter): void {
    this.adapter = adapter
  }

  /** 卸载适配器；只有当前适配器匹配时才清空，避免误删新实例 */
  detachAdapter(adapter: EditorBridgeAdapter): void {
    if (this.adapter === adapter) this.adapter = null
  }

  /** 读取编辑器当前选区与上下文 */
  getSelectionSnapshot(contextLength?: number): EditorSelectionSnapshot | null {
    return this.adapter?.getSelectionSnapshot(contextLength) ?? null
  }

  /** 用文本替换当前选区 */
  replaceSelection(text: string): void {
    this.adapter?.replaceSelection(text)
  }

  /** 在光标处插入文本；编辑器未就绪时返回 false */
  insertText(text: string): boolean {
    if (!this.adapter) return false
    this.adapter.insertText(text)
    return true
  }

  /** 聚焦编辑器 */
  focus(): void {
    this.adapter?.focus()
  }
}

/** 创建独立的桥接对象（每个编辑器实例一个） */
export function createEditorBridge(): EditorBridge {
  return new EditorBridge()
}
