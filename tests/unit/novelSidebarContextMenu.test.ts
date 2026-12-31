import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { pickDefaultNewChapterVolumeId } from '../../src/renderer/src/components/NovelEditorWithSidebar'

describe('新建章节默认所属卷', () => {
  it('优先使用最后一个卷', () => {
    expect(pickDefaultNewChapterVolumeId([{ id: 'v1' }, { id: 'v2' }, { id: 'v3' }])).toBe('v3')
    expect(pickDefaultNewChapterVolumeId([{ id: 'only' }])).toBe('only')
  })

  it('没有卷时返回 null', () => {
    expect(pickDefaultNewChapterVolumeId([])).toBeNull()
  })
})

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

describe('章节侧栏头部紧凑工具栏', () => {
  const sidebar = readFileSync('src/renderer/src/components/NovelEditorWithSidebar.tsx', 'utf8')

  it('头部按钮为 VSCode 式 icon-only 紧凑按钮', () => {
    expect(sidebar).toContain('role="toolbar"')
    expect(sidebar).toContain('aria-label="小说设置"')
    expect(sidebar).toContain('aria-label="新建章节"')
    expect(sidebar).toContain('aria-label="新建卷"')
    expect(sidebar).toContain('aria-label="关系图"')
    expect(sidebar).toContain('aria-label="大纲"')
  })

  it('头部不再使用带文字的大按钮', () => {
    expect(sidebar).not.toMatch(/<SettingOutlined \/>\s*设置/)
    expect(sidebar).not.toMatch(/<PlusOutlined \/>\s*新建章节/)
    expect(sidebar).not.toMatch(/<ApartmentOutlined \/>\s*关系图/)
    expect(sidebar).not.toMatch(/<ProfileOutlined \/>\s*大纲/)
    expect(sidebar).not.toMatch(/导出中…/)
  })

  it('提供 FolderPlusOutlined 图标用于新建卷', () => {
    const icons = readFileSync('src/renderer/src/components/icons.tsx', 'utf8')
    expect(icons).toContain('FolderPlusOutlined')
  })
})

describe('关系图弹窗', () => {
  const sidebar = readFileSync('src/renderer/src/components/NovelEditorWithSidebar.tsx', 'utf8')
  const main = readFileSync('src/renderer/src/components/MainEditWindow.tsx', 'utf8')

  it('侧栏关系图按钮在弹窗中打开 RelationsView，不再新开 Tab', () => {
    expect(sidebar).toContain('const [relationsOpen, setRelationsOpen]')
    expect(sidebar).toContain('<RelationsView')
    expect(sidebar).not.toContain('props.onOpenRelations')
  })

  it('顶部菜单「设定 → 关系图」通过侧栏句柄触发弹窗', () => {
    expect(sidebar).toContain('openRelations: () => void')
    expect(main).toContain('handle.openRelations()')
    expect(main).not.toContain('onOpenRelations={')
  })
})
