/**
 * 编辑器右键菜单的共享类型。
 * 渲染层负责采集选区，主进程负责弹出原生菜单。
 */

/** 右键菜单请求：把当前选区信息交给主进程 */
export interface EditorContextMenuPayload {
  /** 是否存在非空选中文本 */
  hasSelection: boolean
  /** 选中文本；未选中时为空字符串 */
  text: string
}

/** 通过 IPC 传递的选中文本上限，避免超大选区占用主进程 */
export const EDITOR_CONTEXT_MENU_MAX_TEXT_LENGTH = 5000
