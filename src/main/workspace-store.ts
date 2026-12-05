/**
 * 工作区状态持久化。
 * 存到 userData/workspace-history.json，避免 localStorage 按页面来源隔离
 * （dev 的 localhost、preview 的 file:// 与打包版互不相通）。
 */
import { app } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import {
  MAX_WORKSPACE_HISTORY,
  type WorkspaceHistoryItem,
  type WorkspaceState
} from '../utils/workspace'

/** 空状态：既没有上次路径也没有历史 */
const EMPTY_STATE: WorkspaceState = { lastWorkspacePath: '', history: [] }

/** 持久化文件路径：位于应用 userData 目录 */
function storeFilePath(): string {
  return path.join(app.getPath('userData'), 'workspace-history.json')
}

/** 从路径中取目录名，兼容 macOS / Windows 分隔符 */
function getWorkspaceName(workspacePath: string): string {
  const normalized = workspacePath.replace(/[/\\]+$/, '')
  const segments = normalized.split(/[/\\]/)
  return segments[segments.length - 1] || normalized
}

/** 校验并规范化单条历史记录 */
function normalizeItem(value: unknown): WorkspaceHistoryItem | null {
  if (!value || typeof value !== 'object') return null
  const item = value as Record<string, unknown>
  if (typeof item.path !== 'string' || !item.path.trim()) return null
  return {
    path: item.path,
    name:
      typeof item.name === 'string' && item.name.trim()
        ? item.name.trim()
        : getWorkspaceName(item.path),
    lastOpenedAt:
      typeof item.lastOpenedAt === 'number' && Number.isFinite(item.lastOpenedAt)
        ? item.lastOpenedAt
        : 0
  }
}

/** 校验并规范化状态：去重、按时间倒序并限制条数 */
function normalizeState(value: unknown): WorkspaceState {
  if (!value || typeof value !== 'object') return { ...EMPTY_STATE }
  const raw = value as Record<string, unknown>
  const history: WorkspaceHistoryItem[] = []
  const seen = new Set<string>()
  if (Array.isArray(raw.history)) {
    for (const entry of raw.history) {
      const item = normalizeItem(entry)
      if (!item || seen.has(item.path)) continue
      seen.add(item.path)
      history.push(item)
    }
  }
  history.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
  return {
    lastWorkspacePath:
      typeof raw.lastWorkspacePath === 'string' ? raw.lastWorkspacePath : '',
    history: history.slice(0, MAX_WORKSPACE_HISTORY)
  }
}

/** 判断持久化文件是否已存在，用于决定是否需要迁移 */
export function workspaceStoreExists(): boolean {
  return fs.existsSync(storeFilePath())
}

/** 写入状态：先写临时文件再重命名，避免中途退出留下损坏文件 */
function writeState(state: WorkspaceState): void {
  const target = storeFilePath()
  const temp = `${target}.tmp`
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(temp, JSON.stringify(state, null, 2), 'utf8')
  fs.renameSync(temp, target)
}

/** 读取状态；文件不存在或损坏时返回空状态 */
export function getWorkspaceState(): WorkspaceState {
  try {
    const raw = fs.readFileSync(storeFilePath(), 'utf8')
    return normalizeState(JSON.parse(raw))
  } catch {
    return { ...EMPTY_STATE }
  }
}

/** 记录一次成功打开：写入上次路径并置顶历史 */
export function rememberWorkspace(workspacePath: string): WorkspaceState {
  if (typeof workspacePath !== 'string' || !workspacePath.trim()) {
    return getWorkspaceState()
  }
  const current = getWorkspaceState()
  const next: WorkspaceState = {
    lastWorkspacePath: workspacePath,
    history: [
      { path: workspacePath, name: getWorkspaceName(workspacePath), lastOpenedAt: Date.now() },
      ...current.history.filter((item) => item.path !== workspacePath)
    ].slice(0, MAX_WORKSPACE_HISTORY)
  }
  writeState(next)
  return next
}

/** 移除一条历史；若为上次路径则一并清空，避免下次启动仍尝试打开 */
export function removeWorkspace(workspacePath: string): WorkspaceState {
  const current = getWorkspaceState()
  const next: WorkspaceState = {
    lastWorkspacePath:
      current.lastWorkspacePath === workspacePath ? '' : current.lastWorkspacePath,
    history: current.history.filter((item) => item.path !== workspacePath)
  }
  writeState(next)
  return next
}

/** 清空全部工作区记录 */
export function clearWorkspaceHistory(): WorkspaceState {
  const next: WorkspaceState = { ...EMPTY_STATE }
  writeState(next)
  return next
}

/**
 * 首次迁移：仅在持久化文件不存在时导入旧 localStorage 记录。
 * 已存在文件时直接返回当前状态，避免覆盖新数据。
 */
export function importWorkspaceState(value: unknown): WorkspaceState {
  if (workspaceStoreExists()) return getWorkspaceState()
  const next = normalizeState(value)
  writeState(next)
  return next
}
