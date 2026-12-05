import { describe, expect, it } from 'vitest'
import {
  createWorkspaceTabsSession,
  normalizeWorkspaceTabsSession,
  persistedTabKey
} from '../../src/renderer/src/utils/workspaceTabs'
import type { EditTab } from '../../src/renderer/src/components/MainEditWindow'

describe('工作区标签会话', () => {
  it('生成会话时保留支持的标签并去重，旧类型被忽略', () => {
    const tabs: EditTab[] = [
      { key: 'n1', type: 'novel', title: '小说 A', novelPath: '/tmp/a' },
      { key: 'n1-dup', type: 'novel', title: '小说 A 重复', novelPath: '/tmp/a' },
      { key: 'r1', type: 'role', title: '角色', roleFilePath: '/tmp/a.role' },
      { key: 'l1', type: 'lore', title: '设定库' },
      // chapter 属于旧类型，不参与持久化
      { key: 'c1', type: 'chapter', title: '旧章节标签' }
    ]

    const session = createWorkspaceTabsSession(tabs, 'lore-library')

    expect(session.version).toBe(1)
    expect(session.tabs).toEqual([
      { type: 'novel', novelPath: '/tmp/a' },
      { type: 'role', roleFilePath: '/tmp/a.role' },
      { type: 'lore' }
    ])
    expect(session.activeKey).toBe('lore-library')
  })

  it('激活标签不在会话中时清空 activeKey', () => {
    const session = createWorkspaceTabsSession(
      [{ key: 'l1', type: 'lore', title: '设定库' }],
      'missing-key'
    )

    expect(session.activeKey).toBeUndefined()
  })

  it('关系图标签缺少章节文件时不持久化', () => {
    const session = createWorkspaceTabsSession([
      { key: 'rel', type: 'relations', title: '关系图', novelPath: '/tmp/a' }
    ])

    expect(session.tabs).toEqual([])
  })

  it('规范化会话时丢弃损坏项并补全关系图标题', () => {
    const session = normalizeWorkspaceTabsSession({
      version: 1,
      activeKey: 'relations-/tmp/a',
      tabs: [
        { type: 'relations', novelPath: '/tmp/a', chapterFilePath: '/tmp/a.chapter' },
        // 非 Markdown 文件标签不受支持
        { type: 'file', filePath: '/tmp/notes.txt' },
        { type: 'file', filePath: '/tmp/notes.md' },
        { type: 'novel', novelPath: '' },
        'invalid'
      ]
    })

    expect(session).not.toBeNull()
    expect(session?.tabs).toEqual([
      {
        type: 'relations',
        novelPath: '/tmp/a',
        chapterFilePath: '/tmp/a.chapter',
        chapterId: undefined,
        title: '关系图'
      },
      { type: 'file', filePath: '/tmp/notes.md' }
    ])
    expect(session?.activeKey).toBe('relations-/tmp/a')
  })

  it('会话版本不匹配时返回 null', () => {
    expect(normalizeWorkspaceTabsSession({ version: 2, tabs: [] })).toBeNull()
    expect(normalizeWorkspaceTabsSession(null)).toBeNull()
  })

  it('标签 key 与打开逻辑保持一致', () => {
    expect(persistedTabKey({ type: 'novel', novelPath: '/tmp/a' })).toBe('novel-/tmp/a')
    expect(persistedTabKey({ type: 'role', roleFilePath: '/tmp/a.role' })).toBe('role-/tmp/a.role')
    expect(persistedTabKey({ type: 'lore' })).toBe('lore-library')
  })
})
