/**
 * 工作区历史：由主进程持久化到 userData，dev / preview / 打包版共享。
 * 这里只保留旧的 localStorage 读取，用于首次升级时迁移数据。
 */
import { LocalStorageKeys } from './LocalStorageKeys'
import { MAX_WORKSPACE_HISTORY, type WorkspaceHistoryItem } from '../../../utils/workspace'

/** 从路径中取目录名，兼容 macOS / Windows 分隔符 */
function getWorkspaceName(path: string): string {
  const normalized = path.replace(/[/\\]+$/, '')
  const segments = normalized.split(/[/\\]/)
  return segments[segments.length - 1] || normalized
}

/** 判断是否为合法的历史记录项 */
function isHistoryItem(value: unknown): value is WorkspaceHistoryItem {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<WorkspaceHistoryItem>
  return typeof item.path === 'string' && item.path.length > 0
}

/** 读取旧版本保存在 localStorage 的历史，供首次迁移使用 */
export function readWorkspaceHistory(): WorkspaceHistoryItem[] {
  try {
    const raw = localStorage.getItem(LocalStorageKeys.WORKSPACE_HISTORY)
    if (!raw) return []

    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []

    const seen = new Set<string>()
    return parsed
      .filter(isHistoryItem)
      .map((item) => ({
        path: item.path,
        name: typeof item.name === 'string' && item.name ? item.name : getWorkspaceName(item.path),
        lastOpenedAt: typeof item.lastOpenedAt === 'number' ? item.lastOpenedAt : 0
      }))
      // 同一路径只保留最先出现（最新）的一条
      .filter((item) => {
        if (seen.has(item.path)) return false
        seen.add(item.path)
        return true
      })
      .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
      .slice(0, MAX_WORKSPACE_HISTORY)
  } catch {
    return []
  }
}

/** 格式化最后打开时间：刚刚 / N 分钟前 / 今天 HH:mm / YYYY-MM-DD HH:mm */
export function formatLastOpened(timestamp: number): string {
  if (!timestamp) return '未知时间'

  const now = Date.now()
  const diff = now - timestamp
  if (diff >= 0 && diff < 60 * 1000) return '刚刚'
  if (diff >= 0 && diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`

  const date = new Date(timestamp)
  const today = new Date()
  const sameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate()

  const pad = (value: number): string => String(value).padStart(2, '0')
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  if (sameDay) return `今天 ${time}`

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${time}`
}
