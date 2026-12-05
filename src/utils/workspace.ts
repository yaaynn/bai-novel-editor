/**
 * 工作区状态共享类型。
 * 主进程持久化、preload 接口与渲染层展示共用，避免各处重复定义。
 */

/** 工作区历史记录项 */
export interface WorkspaceHistoryItem {
  /** 工作区完整路径 */
  path: string
  /** 工作区目录名（用于展示） */
  name: string
  /** 最后打开时间（毫秒时间戳） */
  lastOpenedAt: number
}

/** 持久化的工作区状态：上次打开的路径与最近列表 */
export interface WorkspaceState {
  /** 上次成功打开的工作区；空字符串表示没有 */
  lastWorkspacePath: string
  /** 最近打开列表，按时间倒序 */
  history: WorkspaceHistoryItem[]
}

/** 历史记录最多保留条数 */
export const MAX_WORKSPACE_HISTORY = 10
