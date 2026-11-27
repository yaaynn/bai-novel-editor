/**
 * 设定头像读取（主进程）。
 * 只允许读取工作区内的图片文件，并限制格式与大小，避免渲染层任意读取磁盘。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import {
  LORE_AVATAR_MAX_BYTES,
  type LoreAvatarRequest,
  type LoreAvatarResult
} from '../utils/lore-avatar'

/** 允许的头像格式与对应 MIME 类型 */
const AVATAR_MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp'
}

/** 读取设定头像并转为 data URL；失败时返回可展示的错误信息 */
export async function readLoreAvatar(request: LoreAvatarRequest): Promise<LoreAvatarResult> {
  const avatar = request.avatar?.trim()
  const workspacePath = request.workspacePath?.trim()
  if (!avatar || !workspacePath) {
    return { success: false, error: '头像路径为空' }
  }

  // 相对路径基于工作区解析；绝对路径也必须落在工作区内
  const workspaceRoot = path.resolve(workspacePath)
  const resolved = path.resolve(workspaceRoot, avatar)
  if (resolved !== workspaceRoot && !resolved.startsWith(`${workspaceRoot}${path.sep}`)) {
    return { success: false, error: '头像必须位于工作区内' }
  }

  const mime = AVATAR_MIME_MAP[path.extname(resolved).toLowerCase()]
  if (!mime) {
    return { success: false, error: '不支持的图片格式' }
  }

  try {
    const stat = await fs.promises.stat(resolved)
    if (!stat.isFile()) {
      return { success: false, error: '头像路径不是文件' }
    }
    if (stat.size > LORE_AVATAR_MAX_BYTES) {
      return { success: false, error: '头像文件超过 5MB' }
    }

    const buffer = await fs.promises.readFile(resolved)
    return { success: true, dataUrl: `data:${mime};base64,${buffer.toString('base64')}` }
  } catch {
    return { success: false, error: '读取头像失败' }
  }
}
