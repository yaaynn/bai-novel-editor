// 小说导出相关的公共类型与纯文本生成逻辑
// 说明：本文件不依赖 Electron / Node，可同时被主进程、preload 和渲染层引用

/** 支持的导出格式 */
export type ExportFormat = 'md' | 'txt' | 'docx'

/** 导出时的单章数据 */
export interface ExportChapter {
  title: string
  content: string
}

/** 导出时的单卷数据 */
export interface ExportVolume {
  title: string
  chapters: ExportChapter[]
}

/** 导出请求：由渲染层组装后交给主进程处理 */
export interface ExportNovelPayload {
  /** 小说名称，用作默认文件名与文档标题 */
  novelName: string
  author?: string
  description?: string
  volumes: ExportVolume[]
  format: ExportFormat
}

/** 导出结果：主进程弹保存框并写盘后返回 */
export interface ExportResult {
  success: boolean
  /** 用户取消了保存对话框 */
  canceled?: boolean
  /** 实际写入的文件路径 */
  filePath?: string
  /** 失败原因 */
  error?: string
}

/**
 * 去掉章节正文开头与章节标题重复的一级标题，避免导出后出现两个标题。
 * 仅当首个非空行是 `# 章节标题` 时才移除，其他情况保持原文。
 */
export function stripLeadingChapterTitle(content: string, title: string): string {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/)
  let start = 0

  // 跳过开头的空行
  while (start < lines.length && lines[start].trim() === '') {
    start++
  }

  const firstLine = lines[start]?.trim() ?? ''
  const headingText = /^#\s+(.+)$/.exec(firstLine)?.[1]?.trim() ?? ''
  if (headingText && headingText === title.trim()) {
    start++
  }

  return lines.slice(start).join('\n').replace(/^\n+/, '')
}

/** 生成 Markdown 导出内容：卷为一级标题，章为二级标题 */
export function buildMarkdown(payload: ExportNovelPayload): string {
  const blocks: string[] = [`# ${payload.novelName}`]

  // 作者与简介作为文首信息
  const meta: string[] = []
  if (payload.author?.trim()) meta.push(`作者：${payload.author.trim()}`)
  if (payload.description?.trim()) meta.push(payload.description.trim())
  if (meta.length > 0) blocks.push(meta.join('\n\n'))

  payload.volumes.forEach((volume) => {
    blocks.push(`# ${volume.title}`)
    volume.chapters.forEach((chapter) => {
      blocks.push(`## ${chapter.title}`)
      const body = stripLeadingChapterTitle(chapter.content, chapter.title).trim()
      if (body) blocks.push(body)
    })
  })

  return `${blocks.join('\n\n')}\n`
}

/** 去掉常见 Markdown 标记，得到纯文本 */
function stripMarkdown(text: string): string {
  return text
    .replace(/^\uFEFF/, '')
    .replace(/```[\s\S]*?```/g, '') // 代码块整体移除
    .replace(/^#{1,6}\s+/gm, '') // 标题标记
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // 图片
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // 链接保留文字
    .replace(/^>\s?/gm, '') // 引用
    .replace(/^\s*[-*+]\s+/gm, '') // 无序列表
    .replace(/^\s*\d+\.\s+/gm, '') // 有序列表
    .replace(/[*_~`]/g, '') // 行内强调符号
    .replace(/\n{3,}/g, '\n\n') // 压缩多余空行
    .trim()
}

/** 生成 TXT 导出内容：卷/章标题以纯文本呈现 */
export function buildPlainText(payload: ExportNovelPayload): string {
  const blocks: string[] = [payload.novelName]

  const meta: string[] = []
  if (payload.author?.trim()) meta.push(`作者：${payload.author.trim()}`)
  if (payload.description?.trim()) meta.push(stripMarkdown(payload.description))
  if (meta.length > 0) blocks.push(meta.join('\n\n'))

  payload.volumes.forEach((volume) => {
    blocks.push(volume.title)
    volume.chapters.forEach((chapter) => {
      blocks.push(chapter.title)
      const body = stripMarkdown(stripLeadingChapterTitle(chapter.content, chapter.title))
      if (body) blocks.push(body)
    })
  })

  return `${blocks.join('\n\n')}\n`
}
