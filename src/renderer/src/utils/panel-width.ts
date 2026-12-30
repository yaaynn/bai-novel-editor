/**
 * 面板宽度的本地读写。
 * 拖拽结束保存宽度，打开时读取并限制在允许范围内。
 */

/** 读取面板宽度；缺失、非法或越界时回退默认值 */
export function loadPanelWidth(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = Number(localStorage.getItem(key))
    if (!Number.isFinite(raw) || raw <= 0) return fallback
    return Math.min(max, Math.max(min, raw))
  } catch {
    return fallback
  }
}

/** 保存面板宽度；取整后写入，存储不可用时忽略 */
export function savePanelWidth(key: string, width: number): void {
  if (!Number.isFinite(width) || width <= 0) return
  try {
    localStorage.setItem(key, String(Math.round(width)))
  } catch {
    // 本地存储不可用不影响拖拽本身
  }
}

/** 窗口内容区不足 720px 时，章节面板改用抽屉。 */
export function shouldUseChapterDrawer(windowWidth: number, editorWidth?: number): boolean {
  if (windowWidth < 720) return true
  return editorWidth !== undefined && editorWidth < 720
}
