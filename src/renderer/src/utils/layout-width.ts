/** 极窄容器下不再渲染侧边面板的宽度阈值（像素） */
export const MIN_VISIBLE_PANE_WIDTH = 160

export interface ClampPaneWidthOptions {
  /** 用户期望或持久化的面板宽度 */
  desired: number
  /** 分栏容器实际宽度；null 表示尚未测量 */
  containerWidth: number | null
  minWidth: number
  maxWidth: number
  /** 另一侧必须保留的最小宽度 */
  otherPaneMinWidth: number
}

/**
 * 按容器可用空间钳制面板宽度：容器极窄时允许低于 minWidth，优先避免撑出可视范围。
 */
export function clampPaneWidth(options: ClampPaneWidthOptions): number {
  const { desired, containerWidth, minWidth, maxWidth, otherPaneMinWidth } = options
  const upper =
    containerWidth === null
      ? maxWidth
      : Math.min(maxWidth, Math.max(0, containerWidth - otherPaneMinWidth))
  const lower = Math.min(minWidth, upper)
  return Math.min(upper, Math.max(lower, desired))
}
