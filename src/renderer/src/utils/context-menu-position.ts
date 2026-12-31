/** 右键菜单距视口边缘的最小留白（像素） */
const VIEWPORT_MARGIN = 8

/**
 * 把右键菜单左上角钳制在视口内，避免靠近边缘时被截断。
 */
export function clampContextMenuPosition(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
  menuWidth: number,
  menuHeight: number
): { x: number; y: number } {
  const maxX = Math.max(VIEWPORT_MARGIN, viewportWidth - menuWidth)
  const maxY = Math.max(VIEWPORT_MARGIN, viewportHeight - menuHeight)
  return {
    x: Math.min(Math.max(VIEWPORT_MARGIN, x), maxX),
    y: Math.min(Math.max(VIEWPORT_MARGIN, y), maxY)
  }
}
