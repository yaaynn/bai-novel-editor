import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AIWritingComposer } from '../../src/renderer/src/components/AIWritingComposer'

describe('AI 写作输入框', () => {
  it('没有配置服务时保留输入并禁用发送', () => {
    const html = renderToStaticMarkup(createElement(AIWritingComposer, {
      value: '故事开头',
      onChange: () => {},
      onSend: () => {},
      onStop: () => {},
      streaming: false,
      disabled: true,
      selectionLength: 0
    }))
    expect(html).toContain('aria-label="写作要求"')
    expect(html).toContain('故事开头')
    expect(html).toMatch(/<button[^>]*disabled=""/)
    expect(html).toContain('发送')
  })

  it('生成时提供停止操作而不是发送', () => {
    const html = renderToStaticMarkup(createElement(AIWritingComposer, {
      value: '',
      onChange: () => {},
      onSend: () => {},
      onStop: () => {},
      streaming: true,
      selectionLength: 10
    }))
    expect(html).toContain('停止')
    expect(html).toContain('参考选中 10 字')
    expect(html).not.toContain('>发送<')
  })
})
