import { describe, expect, it } from 'vitest'
import { MIN_VISIBLE_PANE_WIDTH, clampPaneWidth } from '../../src/renderer/src/utils/layout-width'

const base = { desired: 320, minWidth: 240, maxWidth: 560, otherPaneMinWidth: 360 }

describe('clampPaneWidth', () => {
  it('容器宽度未知时按 desired 与 min/max 钳制', () => {
    expect(clampPaneWidth({ ...base, containerWidth: null, desired: 800 })).toBe(560)
    expect(clampPaneWidth({ ...base, containerWidth: null, desired: 100 })).toBe(240)
  })

  it('容器足够宽时保留 desired', () => {
    expect(clampPaneWidth({ ...base, containerWidth: 1200 })).toBe(320)
  })

  it('容器变窄时压缩到可用宽度且不超过容器', () => {
    expect(clampPaneWidth({ ...base, containerWidth: 720, desired: 500 })).toBe(360)
  })

  it('极窄容器下允许低于 minWidth，避免撑出可视范围', () => {
    expect(clampPaneWidth({ ...base, containerWidth: 420 })).toBe(60)
    expect(clampPaneWidth({ ...base, containerWidth: 100 })).toBe(0)
  })

  it('MIN_VISIBLE_PANE_WIDTH 为 160', () => {
    expect(MIN_VISIBLE_PANE_WIDTH).toBe(160)
  })
})
