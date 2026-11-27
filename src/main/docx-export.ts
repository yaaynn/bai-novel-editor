// DOCX 生成：把导出数据转换为 Word 文档
// 说明：本文件只依赖 docx 库，不涉及 Electron/文件系统，便于单独复用与测试
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun
} from 'docx'
import { ExportNovelPayload, stripLeadingChapterTitle } from '../utils/novel-export'

/** 统一的中文字体设置（ASCII 用 Times New Roman，中文用宋体） */
const CJK_FONT = {
  ascii: 'Times New Roman',
  hAnsi: 'Times New Roman',
  eastAsia: '宋体'
}

/** 正文章节内的标题从三级标题开始，保证低于“卷/章”标题层级 */
const BODY_HEADINGS: (typeof HeadingLevel)[keyof typeof HeadingLevel][] = [
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
  HeadingLevel.HEADING_6,
  HeadingLevel.HEADING_6
]

/** 行内样式选项 */
interface InlineOptions {
  bold?: boolean
  italics?: boolean
  strike?: boolean
  code?: boolean
}

/** 创建统一字体的文本片段 */
function createRun(text: string, options: InlineOptions = {}): TextRun {
  return new TextRun({
    text,
    bold: options.bold,
    italics: options.italics,
    strike: options.strike,
    font: options.code ? { ascii: 'Courier New', hAnsi: 'Courier New', eastAsia: '宋体' } : CJK_FONT
  })
}

/**
 * 解析一行中的常见行内 Markdown 语法：粗体、斜体、删除线、行内代码、链接、图片。
 * 返回用于 Word 的文本片段数组。
 */
function parseInline(line: string, defaults: InlineOptions = {}): TextRun[] {
  const runs: TextRun[] = []
  // 把外部样式（如引用行的斜体）合并到每个片段上
  const emit = (text: string, options: InlineOptions = {}): void => {
    if (!text) return
    runs.push(createRun(text, { ...defaults, ...options }))
  }

  // 依次匹配行内语法；未匹配到的普通文本原样保留
  const pattern = /(\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*]+\*|_[^_]+_|`[^`]+`|!\[[^\]]*\]\([^)]*\)|\[([^\]]+)\]\([^)]*\))/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      emit(line.slice(lastIndex, match.index))
    }

    const token = match[0]
    if (token.startsWith('**') || token.startsWith('__')) {
      // 粗体
      emit(token.slice(2, -2), { bold: true })
    } else if (token.startsWith('~~')) {
      // 删除线
      emit(token.slice(2, -2), { strike: true })
    } else if (token.startsWith('`')) {
      // 行内代码
      emit(token.slice(1, -1), { code: true })
    } else if (token.startsWith('![')) {
      // 图片：Word 中不导出图片，直接忽略
    } else if (token.startsWith('[')) {
      // 链接：只保留可读文字
      const linkText = match[2] ?? token.slice(1, token.indexOf(']'))
      emit(linkText)
    } else {
      // 斜体
      emit(token.slice(1, -1), { italics: true })
    }

    lastIndex = pattern.lastIndex
  }

  if (lastIndex < line.length) {
    emit(line.slice(lastIndex))
  }
  if (runs.length === 0) {
    emit(line)
  }

  return runs
}

/**
 * 把 Markdown 正文转换为 Word 段落。
 * 支持标题、引用、分隔线、无序/有序列表、代码块，其余按普通段落处理。
 */
function markdownToParagraphs(markdown: string): Paragraph[] {
  const paragraphs: Paragraph[] = []
  const lines = markdown.split(/\r?\n/)
  let inCodeBlock = false
  const codeLines: string[] = []

  const flushCodeBlock = (): void => {
    if (codeLines.length === 0) return
    paragraphs.push(
      new Paragraph({
        children: [createRun(codeLines.join('\n'), { code: true })],
        spacing: { after: 160 }
      })
    )
    codeLines.length = 0
  }

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()

    // 代码块开关
    if (/^```/.test(trimmed)) {
      if (inCodeBlock) flushCodeBlock()
      inCodeBlock = !inCodeBlock
      continue
    }
    if (inCodeBlock) {
      codeLines.push(rawLine)
      continue
    }

    // 空行不生成段落
    if (!trimmed) continue

    // 分隔线
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      paragraphs.push(
        new Paragraph({
          children: [],
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 6, color: 'AAAAAA', space: 1 }
          },
          spacing: { after: 160 }
        })
      )
      continue
    }

    // 标题
    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed)
    if (heading) {
      const hashCount = heading[1].length
      paragraphs.push(
        new Paragraph({
          heading: BODY_HEADINGS[hashCount - 1],
          children: parseInline(heading[2]),
          spacing: { before: 240, after: 120 }
        })
      )
      continue
    }

    // 引用
    const quote = /^>\s?(.*)$/.exec(trimmed)
    if (quote) {
      paragraphs.push(
        new Paragraph({
          indent: { left: 480 },
          children: parseInline(quote[1], { italics: true }),
          spacing: { after: 120 }
        })
      )
      continue
    }

    // 无序列表
    const bullet = /^[-*+]\s+(.*)$/.exec(trimmed)
    if (bullet) {
      paragraphs.push(
        new Paragraph({
          bullet: { level: 0 },
          children: parseInline(bullet[1])
        })
      )
      continue
    }

    // 有序列表：保留序号文本，避免依赖编号定义
    const numbered = /^(\d+)\.\s+(.*)$/.exec(trimmed)
    if (numbered) {
      paragraphs.push(
        new Paragraph({
          indent: { left: 480 },
          children: [createRun(`${numbered[1]}. `), ...parseInline(numbered[2])]
        })
      )
      continue
    }

    // 普通段落
    paragraphs.push(
      new Paragraph({
        children: parseInline(trimmed),
        spacing: { after: 160 }
      })
    )
  }

  flushCodeBlock()
  return paragraphs
}

/** 生成 DOCX 文件的二进制内容 */
export async function buildDocxBuffer(payload: ExportNovelPayload): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: payload.novelName, font: CJK_FONT })]
    })
  ]

  // 文首信息：作者、简介
  if (payload.author?.trim()) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [createRun(`作者：${payload.author.trim()}`)]
      })
    )
  }
  if (payload.description?.trim()) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [createRun(payload.description.trim(), { italics: true })],
        spacing: { after: 240 }
      })
    )
  }

  // 按卷、章顺序输出
  payload.volumes.forEach((volume) => {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        children: [new TextRun({ text: volume.title, font: CJK_FONT })],
        spacing: { before: 360, after: 200 }
      })
    )

    volume.chapters.forEach((chapter) => {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          children: [new TextRun({ text: chapter.title, font: CJK_FONT })],
          spacing: { before: 240, after: 120 }
        })
      )

      const body = stripLeadingChapterTitle(chapter.content, chapter.title)
      children.push(...markdownToParagraphs(body))
    })
  })

  const doc = new Document({
    creator: 'novel-editor',
    title: payload.novelName,
    description: payload.description ?? '',
    sections: [
      {
        properties: {},
        children
      }
    ]
  })

  return Packer.toBuffer(doc)
}
