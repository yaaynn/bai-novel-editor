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

// .chapter 文件格式
export interface ChapterFile {
  name: string
  description: string
  author: string
  cover?: string
  volumes: VolumeInfo[]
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
    chapters: []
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
