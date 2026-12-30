import { describe, expect, it } from 'vitest'
import { shouldUseChapterDrawer } from '../../src/renderer/src/utils/panel-width'

describe('shouldUseChapterDrawer', () => {
  it('窗口内容区宽度低于 720px 时使用抽屉', () => {
    expect(shouldUseChapterDrawer(719)).toBe(true)
  })

  it('窗口内容区宽度达到 720px 时保留分栏', () => {
    expect(shouldUseChapterDrawer(720)).toBe(false)
  })

  it('窗口宽度足够但小说编辑区不足 720px 时使用抽屉', () => {
    expect(shouldUseChapterDrawer(900, 600)).toBe(true)
  })
})
