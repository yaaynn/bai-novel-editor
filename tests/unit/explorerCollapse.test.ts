import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Explorer } from '../../src/renderer/src/components/Explorer'
import { MainEditWindow } from '../../src/renderer/src/components/MainEditWindow'
import { CoreProvider } from '../../src/renderer/src/providers/CoreProvider'
import { LoreProvider } from '../../src/renderer/src/providers/LoreProvider'
import { LocalStorageKeys } from '../../src/renderer/src/utils/LocalStorageKeys'

describe('资源管理器折叠入口', () => {
  it('持久化键为 EXPLORER_VISIBLE', () => {
    expect(LocalStorageKeys.EXPLORER_VISIBLE).toBe('EXPLORER_VISIBLE')
  })

  it('资源管理器头部提供收起按钮', () => {
    const html = renderToStaticMarkup(
      createElement(
        CoreProvider,
        null,
        createElement(Explorer, { fileTreeDataNode: [], onCollapse: () => {} })
      )
    )
    expect(html).toContain('aria-label="收起资源管理器"')
  })

  it('资源管理器收起时主编辑区提供展开按钮', () => {
    const html = renderToStaticMarkup(
      createElement(
        CoreProvider,
        null,
        createElement(
          LoreProvider,
          { workspacePath: '/workspace' },
          createElement(MainEditWindow, {
            explorerVisible: false,
            onShowExplorer: () => {}
          })
        )
      )
    )
    expect(html).toContain('aria-label="展开资源管理器"')
  })
})
