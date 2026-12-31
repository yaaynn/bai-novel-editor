// 章节信息
export interface ChapterInfo {
  id: string
  title: string
  file: string
}

// 卷信息
export interface VolumeInfo {
  id: string
  title: string
  chapters: ChapterInfo[]
  // 本卷独立大纲（可选，旧文件没有该字段）
  outline?: string
}

export type ChapterNumberingScope = 'novel' | 'volume'

export type ChapterNumberingFormat =
  | 'arabic'
  | 'chinese-lower'
  | 'chinese-upper'
  | 'roman'
  | 'custom'

export interface ChapterNumbering {
  scope: ChapterNumberingScope
  format: ChapterNumberingFormat
  template?: string
}

// .chapter 文件格式
export interface ChapterFile {
  name: string
  description: string
  author: string
  cover?: string
  volumes: VolumeInfo[]
  // 新建章节的标题编号规则（可选，旧文件按阿拉伯数字全书连续兼容）
  chapterNumbering?: ChapterNumbering
  // 兼容旧版本：如果没有 volumes，使用 chapters
  chapters?: ChapterInfo[]
  // 当前打开的章节 ID
  currentChapterId?: string
  // 全书总大纲（可选，旧文件没有该字段）
  outline?: string
}

// 获取所有章节（兼容 volumes 和旧版 chapters）
export function getAllChapters(chapterFile: ChapterFile): ChapterInfo[] {
  if (chapterFile.volumes && chapterFile.volumes.length > 0) {
    return chapterFile.volumes.flatMap(v => v.chapters)
  }
  return chapterFile.chapters || []
}

// 获取章节所在卷的索引
export function getChapterVolumeIndex(chapterFile: ChapterFile, chapterId: string): number {
  if (chapterFile.volumes) {
    return chapterFile.volumes.findIndex(v => v.chapters.some(c => c.id === chapterId))
  }
  return -1
}

// 加载的章节数据
export interface LoadedChapter {
  info: ChapterInfo
  content: string
  isDirty: boolean
  lastSaved?: number
}

// 小说状态
export interface NovelState {
  // 小说根目录
  rootPath: string
  // .chapter 文件路径
  chapterFilePath: string
  // 小说元数据
  meta: ChapterFile
  // 当前章节索引
  currentIndex: number
  // 已加载的章节（最多 5 个：当前±2）
  loadedChapters: Map<number, LoadedChapter>
}

// 检查是否为章节文件夹（包含 .chapter 文件的文件夹）
export function isChapterFolder(entries: { name: string; isDirectory: boolean }[]): boolean {
  return entries.some(entry => entry.name === '.chapter' && !entry.isDirectory)
}

// 根据 ID 查找章节在全局列表中的索引
export function findChapterIndexById(chapterFile: ChapterFile, chapterId: string): { index: number; volumeIndex: number } | null {
  if (chapterFile.volumes && chapterFile.volumes.length > 0) {
    let globalIndex = 0
    for (let vIdx = 0; vIdx < chapterFile.volumes.length; vIdx++) {
      const volume = chapterFile.volumes[vIdx]
      for (let cIdx = 0; cIdx < volume.chapters.length; cIdx++) {
        if (volume.chapters[cIdx].id === chapterId) {
          return { index: globalIndex, volumeIndex: vIdx }
        }
        globalIndex++
      }
    }
  }
  // 兼容旧版本
  if (chapterFile.chapters) {
    const idx = chapterFile.chapters.findIndex(c => c.id === chapterId)
    if (idx !== -1) {
      return { index: idx, volumeIndex: -1 }
    }
  }
  return null
}

// 获取全局章节列表
export function getFlatChapterList(chapterFile: ChapterFile): ChapterInfo[] {
  if (chapterFile.volumes && chapterFile.volumes.length > 0) {
    return chapterFile.volumes.flatMap(v => v.chapters)
  }
  return chapterFile.chapters || []
}

export function normalizeChapterNumbering(
  numbering?: Partial<ChapterNumbering>
): ChapterNumbering {
  const scope = numbering?.scope === 'volume' ? 'volume' : 'novel'
  const allowedFormats: ChapterNumberingFormat[] = [
    'arabic',
    'chinese-lower',
    'chinese-upper',
    'roman',
    'custom'
  ]
  const format = allowedFormats.includes(numbering?.format as ChapterNumberingFormat)
    ? (numbering?.format as ChapterNumberingFormat)
    : 'arabic'
  const template =
    typeof numbering?.template === 'string' ? numbering.template : undefined
  return template ? { scope, format, template } : { scope, format }
}

export function isValidChapterNumberTemplate(template: string): boolean {
  return typeof template === 'string' && template.includes('{n}')
}

function toLowerChineseNumber(number: number): string {
  if (!Number.isSafeInteger(number) || number <= 0) return String(number)
  const digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']
  if (number < 10) return digits[number]
  if (number < 100) {
    const ten = Math.floor(number / 10)
    const rest = number % 10
    if (ten === 1) {
      return rest ? `十${digits[rest]}` : '十'
    }
    return `${ten === 1 ? '' : digits[ten]}十${rest ? digits[rest] : ''}`
  }
  if (number < 1000) {
    const hundred = Math.floor(number / 100)
    const rest = number % 100
    if (!rest) return `${digits[hundred]}百`
    if (rest < 10) return `${digits[hundred]}百零${digits[rest]}`
    if (rest === 10) return `${digits[hundred]}百一十`
    if (rest < 20) return `${digits[hundred]}百一${toLowerChineseNumber(rest)}`
    return `${digits[hundred]}百${toLowerChineseNumber(rest)}`
  }
  if (number < 10000) {
    const thousand = Math.floor(number / 1000)
    const rest = number % 1000
    if (!rest) return `${digits[thousand]}千`
    if (rest < 10) return `${digits[thousand]}千零${digits[rest]}`
    if (rest === 10) return `${digits[thousand]}千零一十`
    if (rest < 20) return `${digits[thousand]}千零一${toLowerChineseNumber(rest)}`
    if (rest < 100) return `${digits[thousand]}千零${toLowerChineseNumber(rest)}`
    return `${digits[thousand]}千${toLowerChineseNumber(rest)}`
  }
  return String(number)
}

function toUpperChineseNumber(number: number): string {
  const lower = toLowerChineseNumber(number)
  return lower
    .replaceAll('一', '壹')
    .replaceAll('二', '贰')
    .replaceAll('三', '叁')
    .replaceAll('四', '肆')
    .replaceAll('五', '伍')
    .replaceAll('六', '陆')
    .replaceAll('七', '柒')
    .replaceAll('八', '捌')
    .replaceAll('九', '玖')
    .replaceAll('十', '拾')
    .replaceAll('百', '佰')
    .replaceAll('千', '仟')
    .replaceAll('万', '万')
}

function toRomanNumber(number: number): string {
  if (!Number.isSafeInteger(number) || number <= 0) return String(number)
  if (number > 3999) return String(number)
  const values = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1]
  const numerals = ['M', 'CM', 'D', 'CD', 'C', 'XC', 'L', 'XL', 'X', 'IX', 'V', 'IV', 'I']
  let remaining = number
  let result = ''
  values.forEach((value, index) => {
    while (remaining >= value) {
      result += numerals[index]
      remaining -= value
    }
  })
  return result
}

export function formatChapterNumber(
  number: number,
  format: ChapterNumberingFormat,
  template?: string
): string {
  if (format === 'custom') {
    const safeTemplate = isValidChapterNumberTemplate(template ?? '')
      ? template!
      : '第{n}章'
    return safeTemplate.replaceAll('{n}', String(number))
  }
  if (format === 'chinese-lower') return `第${toLowerChineseNumber(number)}章`
  if (format === 'chinese-upper') return `第${toUpperChineseNumber(number)}章`
  if (format === 'roman') return `第${toRomanNumber(number)}章`
  return `第${number}章`
}

export function getNextChapterNumber(
  numbering: ChapterNumbering,
  chapterFile: ChapterFile,
  volumeId: string
): number {
  if (numbering.scope === 'volume') {
    const volume = chapterFile.volumes.find((item) => item.id === volumeId)
    return (volume?.chapters.length ?? 0) + 1
  }
  return getFlatChapterList(chapterFile).length + 1
}

// 获取章节文件夹的元数据
export async function parseChapterFile(content: string): Promise<ChapterFile> {
  try {
    const data = JSON.parse(content) as ChapterFile
    // 验证必要字段
    if (!data.name || !Array.isArray(data.chapters)) {
      throw new Error('Invalid .chapter file format')
    }
    return data
  } catch (error) {
    // 保留原始错误作为 cause，便于上层排查解析失败原因
    throw new Error('Failed to parse .chapter file: ' + (error as Error).message, { cause: error })
  }
}

// 创建默认的 .chapter 文件内容
export function createDefaultChapterFile(novelName: string): ChapterFile {
  return {
    name: novelName,
    description: '',
    author: '',
    volumes: [],
    chapters: [],
    chapterNumbering: {
      scope: 'novel',
      format: 'chinese-lower'
    }
  }
}

// 生成章节 ID
export function generateChapterId(): string {
  return `ch_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`
}

// 生成卷 ID
export function generateVolumeId(): string {
  return `vol_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`
}
