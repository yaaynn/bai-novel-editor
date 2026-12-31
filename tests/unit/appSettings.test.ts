import { describe, expect, it } from 'vitest'
import {
  APP_SETTINGS_MAX_FONT_LENGTH,
  DEFAULT_APP_SETTINGS,
  FALLBACK_FONTS,
  applyAppSettings,
  normalizeFontList,
  normalizeSettings
} from '../../src/utils/app-settings'

describe('app-settings 纯工具层', () => {
  it('默认设置为跟随默认（空字符串）', () => {
    expect(DEFAULT_APP_SETTINGS).toEqual({ uiFontFamily: '', editorFontFamily: '' })
  })

  it('回退字体清单包含常用中文字体且无重复', () => {
    for (const font of ['系统默认', '苹方-简', '宋体-简', '楷体', 'Menlo', 'Consolas']) {
      expect(FALLBACK_FONTS).toContain(font)
    }
    expect(new Set(FALLBACK_FONTS).size).toBe(FALLBACK_FONTS.length)
  })

  it('normalizeFontList 去重、剔除空值并按 zh-CN 排序', () => {
    expect(
      normalizeFontList([
        { fullName: 'PingFang SC' },
        { fullName: '' },
        { fullName: 'PingFang SC' },
        {},
        { fullName: 'B Font' },
        { fullName: 'A Font' }
      ])
    ).toEqual(['A Font', 'B Font', 'PingFang SC'])
    expect(normalizeFontList([])).toEqual([])
  })

  it('normalizeSettings 非法值回退默认、未知字段忽略、字体字段截断', () => {
    expect(normalizeSettings(null)).toEqual({ uiFontFamily: '', editorFontFamily: '' })
    expect(normalizeSettings({ uiFontFamily: 123, unknown: 'x' })).toEqual({
      uiFontFamily: '',
      editorFontFamily: ''
    })
    expect(
      normalizeSettings({ uiFontFamily: '  楷体  ', editorFontFamily: 'a'.repeat(200) })
    ).toEqual({
      uiFontFamily: '楷体',
      editorFontFamily: 'a'.repeat(APP_SETTINGS_MAX_FONT_LENGTH)
    })
  })

  it('applyAppSettings 空值移除变量、非空写入变量', () => {
    const calls: Array<[string, string?]> = []
    const root = {
      setProperty(name: string, value: string): void {
        calls.push(['set', name, value])
      },
      removeProperty(name: string): void {
        calls.push(['remove', name])
      }
    }
    applyAppSettings({ uiFontFamily: '', editorFontFamily: '' }, root)
    expect(calls).toEqual([
      ['remove', '--app-ui-font'],
      ['remove', '--novel-font-family']
    ])

    calls.length = 0
    applyAppSettings({ uiFontFamily: 'Kaiti SC', editorFontFamily: '' }, root)
    expect(calls).toEqual([
      ['set', '--app-ui-font', 'Kaiti SC'],
      ['remove', '--novel-font-family']
    ])
  })
})
