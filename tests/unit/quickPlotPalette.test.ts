import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { QuickPlotPalette } from '../../src/renderer/src/components/QuickPlotPalette'
import { createEditorBridge } from '../../src/renderer/src/editor/editor-bridge'
import { LoreProvider } from '../../src/renderer/src/providers/LoreProvider'

const baseProps = {
  onClose: () => {},
  bridge: createEditorBridge(),
  novelPath: '/novel',
  chapterTitle: '第一章',
  chapterId: 'c1'
}

const renderPalette = (open: boolean): string =>
  renderToStaticMarkup(
    createElement(
      LoreProvider,
      { workspacePath: '/workspace' },
      createElement(QuickPlotPalette, { ...baseProps, open })
    )
  )

describe('快速剧情浮层', () => {
  it('关闭时不渲染内容', () => {
    expect(renderPalette(false)).toBe('')
  })

  it('打开时提供剧情要求输入框与空输入禁用发送', () => {
    const html = renderPalette(true)
    expect(html).toContain('aria-label="剧情要求"')
    expect(html).toContain('Esc 关闭')
    expect(html).toContain('>生成<')
    expect(html).toMatch(/<button[^>]*disabled=""/)
    expect(html).not.toContain('替换选区')
  })
})
