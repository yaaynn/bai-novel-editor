import { describe, expect, it } from 'vitest'
import { clampContextMenuPosition } from '../../src/renderer/src/utils/context-menu-position'

describe('clampContextMenuPosition', () => {
  it('位置充足时保留鼠标坐标', () => {
    expect(clampContextMenuPosition(120, 200, 1200, 800, 192, 240)).toEqual({ x: 120, y: 200 })
  })

  it('靠近右下角时向左上收拢，避免菜单超出可视范围', () => {
    expect(clampContextMenuPosition(1180, 780, 1200, 800, 192, 240)).toEqual({
      x: 1008,
      y: 560
    })
  })

  it('视口小于菜单时至少保留 8px 边距', () => {
    expect(clampContextMenuPosition(10, 10, 150, 100, 192, 240)).toEqual({ x: 8, y: 8 })
  })
})
