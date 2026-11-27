/**
 * 设定头像读取的共享类型与常量。
 * 主进程负责把本地图片转换为 data URL，渲染层不直接访问文件系统。
 */

/** 头像读取请求：工作区路径 + 设定条目中保存的头像路径 */
export interface LoreAvatarRequest {
  workspacePath: string
  avatar: string
}

/** 头像读取结果 */
export interface LoreAvatarResult {
  success: boolean
  /** 可直接用于 img.src 的 data URL */
  dataUrl?: string
  error?: string
}

/** 单个头像文件大小上限（5MB），避免读取过大文件阻塞主进程 */
export const LORE_AVATAR_MAX_BYTES = 5 * 1024 * 1024

/** 判断头像是否可以由渲染层直接使用（外链或 data URL），无需经过主进程读盘 */
export function isDirectAvatarSource(avatar: string): boolean {
  return /^(https?:\/\/|data:)/i.test(avatar.trim())
}
