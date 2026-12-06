/**
 * 在线更新的共享定义。
 * 主进程与渲染层通过 IPC 共用同一套状态结构，避免两侧字段定义漂移；
 * 本文件不依赖 Electron / Node API，可安全被渲染层引用。
 */

/** 最新版本发布页：macOS 与自动更新不可用时的手动下载入口 */
export const RELEASES_URL = 'https://github.com/yaaynn/bai-novel-editor/releases/latest'

/** 更新流程的状态机取值 */
export type UpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'disabled'

/** 主进程推送给渲染层的更新状态 */
export interface UpdateStatus {
  state: UpdateState
  /** 目标版本号，available / downloaded 时存在 */
  version?: string
  /** 下载进度（0-100），downloading 时存在 */
  percent?: number
  /** 错误信息，error / disabled 时存在 */
  message?: string
  /** 是否由用户手动触发：只有手动检查才提示“已是最新”或失败原因 */
  manual?: boolean
  /** 当前平台是否支持自动下载安装；macOS 无正式签名时走发布页手动下载 */
  canAutoUpdate: boolean
}
