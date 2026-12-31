import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync('src/renderer/src/components/NovelEditorWithSidebar.tsx', 'utf8')

describe('卷/章节树右键菜单', () => {
  it('卷行与章节行都绑定右键菜单，并复用下拉菜单项', () => {
    expect(source).toContain('openTreeContextMenu(event, buildVolumeMenuItems(volume))')
    expect(source).toContain('openTreeContextMenu(event, buildChapterMenuItems(chapter))')
    expect(source).toContain('{buildVolumeMenuItems(volume)}')
    expect(source).toContain('{buildChapterMenuItems(chapter)}')
  })

  it('右键菜单以固定浮层渲染，支持点击外部、Esc 与滚动关闭', () => {
    expect(source).toContain('className="menu fixed z-[9999]')
    expect(source).toContain("event.key === 'Escape'")
    expect(source).toContain("document.addEventListener('mousedown', handleOutsidePointer)")
    expect(source).toContain("document.addEventListener('scroll', close, true)")
  })
})
