import { describe, expect, it } from 'vitest'
import {
  formatChapterNumber,
  getNextChapterNumber,
  isValidChapterNumberTemplate,
  normalizeChapterNumbering,
  type ChapterFile
} from '../../src/renderer/src/types/novel'

const chapterFile: ChapterFile = {
  name: '测试小说',
  description: '',
  author: '',
  volumes: [
    {
      id: 'volume-a',
      title: '第一卷',
      chapters: [
        { id: 'ch-1', title: '第一章', file: 'chapter-001.md' },
        { id: 'ch-2', title: '第二章', file: 'chapter-002.md' }
      ]
    },
    {
      id: 'volume-b',
      title: '第二卷',
      chapters: [
        { id: 'ch-3', title: '第三章', file: 'chapter-003.md' }
      ]
    }
  ]
}

describe('章节编号', () => {
  it('支持阿拉伯数字格式', () => {
    expect(formatChapterNumber(1, 'arabic')).toBe('第1章')
  })

  it('支持简体中文数字格式', () => {
    expect(formatChapterNumber(3, 'chinese-lower')).toBe('第三章')
    expect(formatChapterNumber(11, 'chinese-lower')).toBe('第十一章')
    expect(formatChapterNumber(110, 'chinese-lower')).toBe('第一百一十章')
    expect(formatChapterNumber(1010, 'chinese-lower')).toBe('第一千零一十章')
    expect(formatChapterNumber(1011, 'chinese-lower')).toBe('第一千零一十一章')
    expect(formatChapterNumber(1001, 'chinese-lower')).toBe('第一千零一章')
  })

  it('支持大写中文数字格式', () => {
    expect(formatChapterNumber(4, 'chinese-upper')).toBe('第肆章')
  })

  it('支持罗马数字格式', () => {
    expect(formatChapterNumber(4, 'roman')).toBe('第IV章')
  })

  it('支持自定义模板并替换编号占位符', () => {
    expect(formatChapterNumber(7, 'custom', 'Chapter {n}')).toBe('Chapter 7')
  })

  it('全书连续时跨卷取全部章节数加1', () => {
    expect(
      getNextChapterNumber(
        { scope: 'novel', format: 'chinese-lower' },
        chapterFile,
        'volume-b'
      )
    ).toBe(4)
  })

  it('每卷重开时按目标卷章节数加1', () => {
    expect(
      getNextChapterNumber(
        { scope: 'volume', format: 'chinese-lower' },
        chapterFile,
        'volume-b'
      )
    ).toBe(2)
  })

  it('缺少配置时兼容为阿拉伯数字全书连续', () => {
    expect(normalizeChapterNumbering(undefined)).toEqual({
      scope: 'novel',
      format: 'arabic'
    })
  })

  it('自定义模板必须包含编号占位符', () => {
    expect(isValidChapterNumberTemplate('第{n}章')).toBe(true)
    expect(isValidChapterNumberTemplate('第章')).toBe(false)
  })
})
