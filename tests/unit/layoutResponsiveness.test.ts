import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MainEditWindow } from '../../src/renderer/src/components/MainEditWindow'
import { CoreProvider } from '../../src/renderer/src/providers/CoreProvider'
import { LoreProvider } from '../../src/renderer/src/providers/LoreProvider'

describe('主区 Tab 单行与响应式样式', () => {
  it('标签栏为单行不换行，标题带截断', () => {
    const html = renderToStaticMarkup(
      createElement(
        CoreProvider,
        null,
        createElement(
          LoreProvider,
          { workspacePath: '/workspace' },
          createElement(MainEditWindow, {
            explorerVisible: true,
            onShowExplorer: () => {}
          })
        )
      )
    )
    expect(html).toContain('role="tablist"')
    expect(html).toContain('flex-nowrap')
  })

  it('main.scss 覆盖 daisyUI 的 tabs 换行并修正 Allotment sash 选择器', () => {
    const scss = readFileSync('src/renderer/src/assets/main.scss', 'utf8')
    expect(scss).toContain("[data-testid='main-edit-window'] .tabs")
    expect(scss).toContain('flex-wrap: nowrap')
    expect(scss).toContain("[class*='sash-module_sash__']")
    expect(scss).not.toContain('sash-module_sash__-4OJg')
  })

  it('Tab 按钮自身为 inline-flex，避免 preflight 的 svg display:block 导致图标与标题分行', () => {
    const source = readFileSync('src/renderer/src/components/MainEditWindow.tsx', 'utf8')
    const scss = readFileSync('src/renderer/src/assets/main.scss', 'utf8')
    expect(source).toContain('tab gap-2 inline-flex items-center whitespace-nowrap')
    expect(scss).toMatch(
      /\[data-testid='main-edit-window'\] \.tabs > div > \.tab\s*\{[^}]*display:\s*inline-flex/
    )
    expect(scss).toMatch(
      /\[data-testid='main-edit-window'\] \.tabs > div > \.tab\s*\{[^}]*align-items:\s*center/
    )
  })

  it('章节侧栏与正文编辑器使用 clampPaneWidth', () => {
    const sidebar = readFileSync('src/renderer/src/components/NovelEditorWithSidebar.tsx', 'utf8')
    const editor = readFileSync('src/renderer/src/components/NovelEditor.tsx', 'utf8')
    expect(sidebar).toContain('clampPaneWidth')
    expect(editor).toContain('clampPaneWidth')
    expect(editor).toContain('MIN_VISIBLE_PANE_WIDTH')
  })

  it('编辑器顶部工具栏不裁剪「辅助」下拉菜单', () => {
    const editor = readFileSync('src/renderer/src/components/NovelEditor.tsx', 'utf8')
    // 工具栏行不得使用 overflow 滚动容器，否则 absolute 下拉会被裁剪
    expect(editor).not.toMatch(/justify-between gap-3 overflow-x-auto whitespace-nowrap/)
    // 下拉菜单仍挂在 relative 容器内，向工具栏下方展开
    expect(editor).toContain('<div className="relative">')
    expect(editor).toContain('absolute right-0 top-full z-50 mt-2 w-72')
  })
})
