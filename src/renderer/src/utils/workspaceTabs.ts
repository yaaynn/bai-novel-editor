import type { EditTab } from '../components/MainEditWindow'
import { LocalStorageKeys } from './LocalStorageKeys'

/**
 * 工作区标签会话：只保存重新打开标签所需的最小信息。
 * 正文内容仍在磁盘上，会话只负责记录“上次打开了哪些标签”。
 */
export type PersistedWorkspaceTab =
  | { type: 'novel'; novelPath: string }
  | { type: 'role'; roleFilePath: string }
  | { type: 'file'; filePath: string }
  | { type: 'lore' }
  | {
      type: 'relations'
      novelPath: string
      chapterFilePath: string
      chapterId?: string
      title: string
    }

/** 单个工作区的标签会话 */
export interface WorkspaceTabsSession {
  /** 会话结构版本：后续字段变化时用于忽略旧数据 */
  version: 1
  /** 上次激活的标签 key；对应标签不存在时忽略 */
  activeKey?: string
  /** 标签顺序与描述 */
  tabs: PersistedWorkspaceTab[]
}

/** 当前会话版本 */
const SESSION_VERSION = 1

/** 单个工作区最多恢复的标签数量，避免异常数据拖慢启动 */
const MAX_TABS = 20

/** 判断值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 读取非空字符串并去除首尾空白 */
function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** 每个工作区使用独立存储键，避免不同工作区互相覆盖 */
export function workspaceTabsStorageKey(workspacePath: string): string {
  return `${LocalStorageKeys.WORKSPACE_TABS}:${workspacePath}`
}

/**
 * 标签的稳定 key。
 * 与 MainEditWindow 中实际标签的 key 保持一致，用于去重和校验激活项。
 */
export function persistedTabKey(tab: PersistedWorkspaceTab): string {
  switch (tab.type) {
    case 'novel':
      return `novel-${tab.novelPath}`
    case 'role':
      return `role-${tab.roleFilePath}`
    case 'file':
      return `file-${tab.filePath}`
    case 'lore':
      return 'lore-library'
    case 'relations':
      return `relations-${tab.novelPath}`
    default:
      return ''
  }
}

/** 把运行时标签转为可持久化描述；不支持或缺少必要路径时返回 null */
function toPersistedTab(tab: EditTab): PersistedWorkspaceTab | null {
  switch (tab.type) {
    case 'novel':
      return tab.novelPath ? { type: 'novel', novelPath: tab.novelPath } : null
    case 'role':
      return tab.roleFilePath ? { type: 'role', roleFilePath: tab.roleFilePath } : null
    case 'file':
      return tab.filePath ? { type: 'file', filePath: tab.filePath } : null
    case 'lore':
      return { type: 'lore' }
    case 'relations':
      return tab.novelPath && tab.chapterFilePath
        ? {
            type: 'relations',
            novelPath: tab.novelPath,
            chapterFilePath: tab.chapterFilePath,
            chapterId: tab.relationsChapterId,
            title: tab.title
          }
        : null
    default:
      // chapter 等旧类型不再持久化
      return null
  }
}

/** 从当前标签列表生成会话：去重并限制数量 */
export function createWorkspaceTabsSession(
  tabs: EditTab[],
  activeKey?: string
): WorkspaceTabsSession {
  const persisted: PersistedWorkspaceTab[] = []
  const keys = new Set<string>()

  for (const tab of tabs) {
    const item = toPersistedTab(tab)
    if (!item) continue
    const key = persistedTabKey(item)
    if (!key || keys.has(key)) continue
    keys.add(key)
    persisted.push(item)
    if (persisted.length >= MAX_TABS) break
  }

  return {
    version: SESSION_VERSION,
    // 激活项必须仍在会话中，避免恢复到不存在的标签
    activeKey: activeKey && keys.has(activeKey) ? activeKey : undefined,
    tabs: persisted
  }
}

/** 规范化单个持久化标签；字段非法时返回 null */
function normalizePersistedTab(raw: unknown): PersistedWorkspaceTab | null {
  if (!isRecord(raw)) return null

  switch (raw.type) {
    case 'novel': {
      const novelPath = readString(raw.novelPath)
      return novelPath ? { type: 'novel', novelPath } : null
    }
    case 'role': {
      const roleFilePath = readString(raw.roleFilePath)
      return roleFilePath ? { type: 'role', roleFilePath } : null
    }
    case 'file': {
      const filePath = readString(raw.filePath)
      // 文件标签只支持 Markdown，与资源管理器打开规则一致
      return filePath.endsWith('.md') ? { type: 'file', filePath } : null
    }
    case 'lore':
      return { type: 'lore' }
    case 'relations': {
      const novelPath = readString(raw.novelPath)
      const chapterFilePath = readString(raw.chapterFilePath)
      if (!novelPath || !chapterFilePath) return null
      const chapterId = readString(raw.chapterId)
      return {
        type: 'relations',
        novelPath,
        chapterFilePath,
        chapterId: chapterId || undefined,
        title: readString(raw.title) || '关系图'
      }
    }
    default:
      return null
  }
}

/** 规范化会话：过滤损坏项、去重并校验激活项 */
export function normalizeWorkspaceTabsSession(raw: unknown): WorkspaceTabsSession | null {
  if (!isRecord(raw) || raw.version !== SESSION_VERSION || !Array.isArray(raw.tabs)) {
    return null
  }

  const tabs: PersistedWorkspaceTab[] = []
  const keys = new Set<string>()

  for (const item of raw.tabs) {
    const tab = normalizePersistedTab(item)
    if (!tab) continue
    const key = persistedTabKey(tab)
    if (!key || keys.has(key)) continue
    keys.add(key)
    tabs.push(tab)
    if (tabs.length >= MAX_TABS) break
  }

  const activeKey = readString(raw.activeKey)
  return {
    version: SESSION_VERSION,
    activeKey: activeKey && keys.has(activeKey) ? activeKey : undefined,
    tabs
  }
}

/** 读取指定工作区的标签会话；缺失或损坏时返回 null */
export function readWorkspaceTabsSession(workspacePath: string): WorkspaceTabsSession | null {
  if (!workspacePath) return null
  try {
    const raw = localStorage.getItem(workspaceTabsStorageKey(workspacePath))
    if (!raw) return null
    return normalizeWorkspaceTabsSession(JSON.parse(raw))
  } catch (error) {
    console.error('读取工作区标签会话失败:', error)
    return null
  }
}

/** 保存指定工作区的标签会话 */
export function writeWorkspaceTabsSession(
  workspacePath: string,
  session: WorkspaceTabsSession
): void {
  if (!workspacePath) return
  try {
    localStorage.setItem(workspaceTabsStorageKey(workspacePath), JSON.stringify(session))
  } catch (error) {
    console.error('保存工作区标签会话失败:', error)
  }
}
