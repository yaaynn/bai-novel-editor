import { describe, expect, it } from 'vitest'
import { AppMenuKeys, appMenus } from '../../src/utils/app-menus'

describe('快速剧情菜单', () => {
  it('编辑菜单包含 CmdOrCtrl+I 的快速写剧情项且快捷键不冲突', () => {
    expect(AppMenuKeys.quickPlot).toBe('edit:quick-plot')
    const items = appMenus.flatMap((group) => group.children)
    const matched = items.filter((item) => item.accelerator === 'CmdOrCtrl+I')
    expect(matched).toHaveLength(1)
    expect(matched[0]).toMatchObject({ key: AppMenuKeys.quickPlot, label: '快速写剧情' })
    expect(
      appMenus
        .find((group) => group.key === 'menu-edit')
        ?.children.some((item) => item.key === AppMenuKeys.quickPlot)
    ).toBe(true)
  })
})
