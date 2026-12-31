import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { message, ToastHost } from '../../src/renderer/src/components/notifications'

describe('消息提示', () => {
  afterEach(() => {
    vi.runAllTimers()
    vi.useRealTimers()
  })

  it('显示不同类型的消息，并在延时后移除', () => {
    vi.useFakeTimers()

    message.success('已保存')
    message.error('保存失败')

    const markup = renderToStaticMarkup(createElement(ToastHost))
    expect(markup).toContain('已保存')
    expect(markup).toContain('保存失败')
    expect(markup).toContain('alert-success')
    expect(markup).toContain('alert-error')

    vi.advanceTimersByTime(3000)
    expect(renderToStaticMarkup(createElement(ToastHost))).not.toContain('已保存')
    expect(renderToStaticMarkup(createElement(ToastHost))).not.toContain('保存失败')
  })
})
