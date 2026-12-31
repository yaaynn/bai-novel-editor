import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AIWritingToolStep } from '../../src/renderer/src/components/AIWritingToolStep'

describe('AI 写作工具步骤', () => {
  it('执行中向辅助技术表明正在处理', () => {
    const html = renderToStaticMarkup(createElement(AIWritingToolStep, {
      step: { id: 'one', name: 'search', args: '{}', status: 'running' },
      canConfirm: false,
      onConfirm: () => {},
      onReject: () => {}
    }))
    expect(html).toContain('role="status"')
    expect(html).toContain('aria-label="执行中"')
  })

  it('不可确认时禁用待确认操作', () => {
    const html = renderToStaticMarkup(createElement(AIWritingToolStep, {
      step: { id: 'two', name: 'insert_text', args: '{"content":"正文"}', status: 'pending' },
      canConfirm: false,
      onConfirm: () => {},
      onReject: () => {}
    }))
    expect(html.match(/disabled=""/g)).toHaveLength(2)
    expect(html).toContain('确认写入')
    expect(html).toContain('拒绝')
  })
})
