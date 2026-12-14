/**
 * 编辑器偏好设置的磁盘存储。
 * 文件位于 userData/editor-settings.json，跨开发端口与打包版本保持一致。
 */
import { app } from 'electron'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import {
  EDITOR_SETTINGS_MAX_MODEL_FIELD_LENGTH,
  EDITOR_SETTINGS_MAX_PROMPT_LENGTH,
  type EditorSettings
} from '../utils/editor-settings'

/** 设置文件路径 */
function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'editor-settings.json')
}

/** 校验并归一化磁盘内容，忽略未知字段与非法值 */
function normalizeSettings(raw: unknown): EditorSettings {
  if (!raw || typeof raw !== 'object') return {}
  const value = raw as Record<string, unknown>
  const result: EditorSettings = {}

  if (typeof value.aiInlineHintEnabled === 'boolean') {
    result.aiInlineHintEnabled = value.aiInlineHintEnabled
  }
  if (typeof value.aiInlineHintPrompt === 'string') {
    result.aiInlineHintPrompt = value.aiInlineHintPrompt.slice(
      0,
      EDITOR_SETTINGS_MAX_PROMPT_LENGTH
    )
  }
  // 行内提示可独立选择服务与模型；空字符串表示回退到跟随写作面板
  if (typeof value.aiInlineHintProfileId === 'string') {
    result.aiInlineHintProfileId = value.aiInlineHintProfileId
      .trim()
      .slice(0, EDITOR_SETTINGS_MAX_MODEL_FIELD_LENGTH)
  }
  if (typeof value.aiInlineHintModel === 'string') {
    result.aiInlineHintModel = value.aiInlineHintModel
      .trim()
      .slice(0, EDITOR_SETTINGS_MAX_MODEL_FIELD_LENGTH)
  }

  return result
}

/** 读取编辑器设置；文件不存在或损坏时返回空对象 */
export async function getEditorSettings(): Promise<EditorSettings> {
  try {
    const content = await fs.readFile(getSettingsPath(), 'utf8')
    return normalizeSettings(JSON.parse(content))
  } catch {
    return {}
  }
}

/**
 * 保存编辑器设置：与现有内容合并后原子写入。
 * 返回合并后的完整设置，方便渲染层确认。
 */
export async function saveEditorSettings(patch: EditorSettings): Promise<EditorSettings> {
  const current = await getEditorSettings()
  const next: EditorSettings = {
    ...current,
    ...normalizeSettings(patch)
  }

  const target = getSettingsPath()
  const temp = `${target}.tmp`
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(temp, JSON.stringify(next, null, 2), 'utf8')
  await fs.rename(temp, target)
  return next
}
