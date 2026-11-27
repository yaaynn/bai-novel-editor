// 小说导出：弹保存对话框、生成对应格式内容并写盘
// 说明：Markdown/TXT 为文本，DOCX 由 docx 库生成二进制；所有格式都经由主进程落盘
import { BrowserWindow, dialog } from 'electron'
import { promises as fs } from 'node:fs'
import { ExportNovelPayload, ExportResult, buildMarkdown, buildPlainText } from '../utils/novel-export'
import { buildDocxBuffer } from './docx-export'

/** 各格式对应的保存对话框过滤器 */
const FORMAT_FILTERS: Record<ExportNovelPayload['format'], Electron.FileFilter[]> = {
  md: [{ name: 'Markdown 文件', extensions: ['md'] }],
  txt: [{ name: '文本文件', extensions: ['txt'] }],
  docx: [{ name: 'Word 文档', extensions: ['docx'] }]
}

/** 清理文件名中的非法字符，避免默认文件名无法保存 */
function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]/g, '_').trim()
  return cleaned || '未命名小说'
}

/**
 * 导出小说：弹出保存对话框，按所选格式生成内容并写入文件。
 * @param payload 导出的完整数据
 * @param parentWindow 父窗口，用于让保存对话框以模态方式显示
 */
export async function exportNovel(
  payload: ExportNovelPayload,
  parentWindow?: BrowserWindow
): Promise<ExportResult> {
  try {
    // 确定默认文件名与扩展名
    const extension = payload.format
    const defaultFileName = `${sanitizeFileName(payload.novelName)}.${extension}`
    const options: Electron.SaveDialogOptions = {
      title: '导出小说',
      defaultPath: defaultFileName,
      filters: FORMAT_FILTERS[payload.format],
      properties: ['createDirectory', 'showOverwriteConfirmation']
    }

    // 有父窗口时以模态方式弹出，避免对话框被主窗口遮挡
    const saveResult = parentWindow
      ? await dialog.showSaveDialog(parentWindow, options)
      : await dialog.showSaveDialog(options)

    if (saveResult.canceled || !saveResult.filePath) {
      return { success: false, canceled: true }
    }

    const filePath = saveResult.filePath

    // 按格式生成内容并写盘
    if (payload.format === 'docx') {
      const buffer = await buildDocxBuffer(payload)
      await fs.writeFile(filePath, buffer)
    } else {
      const content = payload.format === 'md' ? buildMarkdown(payload) : buildPlainText(payload)
      await fs.writeFile(filePath, content, 'utf8')
    }

    return { success: true, filePath }
  } catch (error) {
    console.error('导出小说失败:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
