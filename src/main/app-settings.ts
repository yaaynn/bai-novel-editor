/**
 * 软件设置的磁盘存储。
 * 文件位于 userData/app-settings.json，跨开发端口与打包版本保持一致。
 * 模式与 editor-settings.ts 保持一致：原子写 + 损坏容错。
 */
import { app } from 'electron'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import {
  DEFAULT_APP_SETTINGS,
  normalizeSettings,
  type AppSettings
} from '../utils/app-settings'

/** 设置文件路径 */
function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'app-settings.json')
}

/** 读取软件设置；文件不存在或损坏时返回默认设置 */
export async function getAppSettings(): Promise<AppSettings> {
  try {
    const content = await fs.readFile(getSettingsPath(), 'utf8')
    return normalizeSettings(JSON.parse(content))
  } catch {
    return { ...DEFAULT_APP_SETTINGS }
  }
}

/**
 * 保存软件设置：与现有内容合并后原子写入。
 * 返回合并后的完整设置，方便渲染层与广播使用。
 */
export async function saveAppSettings(patch: AppSettings): Promise<AppSettings> {
  const current = await getAppSettings()
  const next: AppSettings = {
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
