/**
 * 设定头像的渲染层加载与缓存。
 * 外链 / data URL 直接返回；本地路径交给主进程读取为 data URL。
 */
import { isDirectAvatarSource, type LoreAvatarResult } from '../../../utils/lore-avatar'

/** 已加载完成的头像缓存：key 为工作区 + 原始路径，值为 data URL 或 null（失败） */
const cache = new Map<string, string | null>()

/** 进行中的请求：避免同一头像并发多次读盘 */
const pending = new Map<string, Promise<string | null>>()

/** 生成缓存 key，工作区变化时不会误用旧工作区的图片 */
function buildCacheKey(workspacePath: string, avatar: string): string {
  return `${workspacePath}\u0000${avatar}`
}

/** 加载设定头像，返回可直接用于 img.src 的地址；失败时返回 null */
export async function loadLoreAvatar(
  workspacePath: string,
  avatar: string
): Promise<string | null> {
  const trimmed = avatar.trim()
  if (!trimmed) return null

  // 外链与 data URL 无需读盘
  if (isDirectAvatarSource(trimmed)) return trimmed

  const key = buildCacheKey(workspacePath, trimmed)
  if (cache.has(key)) return cache.get(key) ?? null

  const running = pending.get(key)
  if (running) return running

  const task = (async (): Promise<string | null> => {
    try {
      const result: LoreAvatarResult = await window.api.readLoreAvatar(workspacePath, trimmed)
      const url = result.success && result.dataUrl ? result.dataUrl : null
      cache.set(key, url)
      return url
    } catch (error) {
      console.error('读取设定头像失败:', error)
      cache.set(key, null)
      return null
    } finally {
      pending.delete(key)
    }
  })()

  pending.set(key, task)
  return task
}
