import { describe, expect, it } from 'vitest'
import {
  getAIHintPartialAcceptKey,
  splitNextHintWord
} from '../../src/renderer/src/editor/ai-inline-hint'

describe('AI 行内提示逐词接受', () => {
  it('splitsChineseWordAndPunctuation', () => {
    expect(splitNextHintWord('你好，世界')).toEqual({
      accepted: '你好，',
      remainder: '世界'
    })
  })

  it('splitsEnglishWordWithLeadingSpace', () => {
    expect(splitNextHintWord(' Next chapter')).toEqual({
      accepted: ' Next',
      remainder: ' chapter'
    })
  })

  it('splitsSymbolOnlyHintByGrapheme', () => {
    expect(splitNextHintWord('……')).toEqual({
      accepted: '…',
      remainder: '…'
    })
  })

  it('mapsWordAcceptanceShortcutByPlatform', () => {
    expect(getAIHintPartialAcceptKey('MacIntel')).toBe('Alt-ArrowRight')
    expect(getAIHintPartialAcceptKey('Win32')).toBe('Ctrl-ArrowRight')
  })
})
