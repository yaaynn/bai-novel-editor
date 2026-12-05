/**
 * 活动编辑器访问入口。
 * 主编辑区根据当前激活的标签页注册插入与读取能力；
 * 底部工具通过它发送文本、分析当前章节人物。
 */

/** 活动编辑器能力 */
export interface ActiveEditorAccess {
  /** 在光标处插入文本；成功返回 true */
  insertText: (text: string) => boolean
  /** 读取当前激活小说章节的正文；没有可用章节时返回 null */
  getContent: () => string | null
}

let activeAccess: ActiveEditorAccess | null = null
// 订阅者：工具面板在章节切换时重新读取正文
const listeners = new Set<() => void>()

/** 注册或清空当前活动编辑器能力，并通知订阅者 */
export function setActiveEditorAccess(next: ActiveEditorAccess | null): void {
  activeAccess = next
  for (const listener of listeners) listener()
}

/** 向当前活动小说编辑器插入文本；没有可用编辑器时返回 false */
export function insertIntoActiveEditor(text: string): boolean {
  return activeAccess ? activeAccess.insertText(text) : false
}

/** 读取当前活动小说章节正文；没有可用章节时返回 null */
export function getActiveEditorContent(): string | null {
  return activeAccess ? activeAccess.getContent() : null
}

/** 订阅活动编辑器变化（切换章节、编辑器卸载等），返回取消订阅函数 */
export function subscribeActiveEditorChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 通知订阅者活动编辑器的章节或内容发生变化 */
export function notifyActiveEditorChanged(): void {
  for (const listener of listeners) listener()
}
