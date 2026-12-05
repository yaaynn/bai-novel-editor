import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatLastOpened } from '../../src/renderer/src/utils/workspaceHistory'

describe('最近工作区时间展示', () => {
  beforeEach(() => {
    // 固定系统时间，保证“今天/分钟前”的判断稳定
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 5, 12, 0, 0))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('没有时间戳时返回未知时间', () => {
    expect(formatLastOpened(0)).toBe('未知时间')
  })

  it('一分钟内显示刚刚', () => {
    expect(formatLastOpened(Date.now() - 30 * 1000)).toBe('刚刚')
  })

  it('一小时内显示分钟数', () => {
    expect(formatLastOpened(Date.now() - 5 * 60 * 1000)).toBe('5 分钟前')
  })

  it('当天显示今天加时间', () => {
    expect(formatLastOpened(new Date(2026, 11, 5, 9, 5, 0).getTime())).toBe('今天 09:05')
  })

  it('跨天显示完整日期时间', () => {
    expect(formatLastOpened(new Date(2026, 11, 1, 8, 7, 0).getTime())).toBe('2026-12-01 08:07')
  })
})
