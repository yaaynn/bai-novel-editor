import { LocalStorageKeys } from './LocalStorageKeys'

/** 工作区历史记录项 */
export interface WorkspaceHistoryItem {
  /** 工作区完整路径 */
  path: string
  /** 工作区目录名（用于展示） */
  name: string
  /** 最后打开时间（毫秒时间戳） */
  lastOpenedAt: number
}

/** 历史记录最多保留条数 */
export const MAX_WORKSPACE_HISTORY = 10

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

/** 读取工作区历史：容错解析、去重、按最后打开时间倒序并限制条数 */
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

/** 写入工作区历史 */
function writeWorkspaceHistory(history: WorkspaceHistoryItem[]): void {
  localStorage.setItem(LocalStorageKeys.WORKSPACE_HISTORY, JSON.stringify(history))
}

/** 记录一次工作区打开：去重后置顶，并返回最新历史 */
export function addWorkspaceHistory(path: string): WorkspaceHistoryItem[] {
  const current = readWorkspaceHistory()
  const next: WorkspaceHistoryItem[] = [
    {
      path,
      name: getWorkspaceName(path),
      lastOpenedAt: Date.now()
    },
    ...current.filter((item) => item.path !== path)
  ].slice(0, MAX_WORKSPACE_HISTORY)

  writeWorkspaceHistory(next)
  return next
}

/** 从历史中移除指定工作区，并返回最新历史 */
export function removeWorkspaceHistory(path: string): WorkspaceHistoryItem[] {
  const next = readWorkspaceHistory().filter((item) => item.path !== path)
  writeWorkspaceHistory(next)
  return next
}

/** 清空工作区历史 */
export function clearWorkspaceHistory(): WorkspaceHistoryItem[] {
  writeWorkspaceHistory([])
  return []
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
