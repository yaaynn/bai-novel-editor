import * as fs from 'node:fs'
import * as path from 'node:path'
import {
  RELATIONS_FILE_NAME,
  type ReadRelationsResult,
  type RelationsFile
} from '../utils/relations'

/**
 * 同一本小说的关系图写入队列。
 * 渲染层可能连续触发多次保存，串行执行可以避免旧数据覆盖新数据。
 */
const saveQueues = new Map<string, Promise<void>>()

/**
 * 读取小说目录下的 .relations.json。
 * - 文件不存在：返回 data = null，由渲染层创建空关系图。
 * - JSON 解析失败：返回 corrupt = true，渲染层提示损坏并禁止静默覆盖。
 */
export async function readRelationsFile(novelPath: string): Promise<ReadRelationsResult> {
  const filePath = path.join(novelPath, RELATIONS_FILE_NAME)
  try {
    const content = await fs.promises.readFile(filePath, 'utf8')
    try {
      // 兼容带 BOM 的 JSON 文件
      const data = JSON.parse(content.replace(/^\uFEFF/, '')) as RelationsFile
      return { data, corrupt: false }
    } catch (error) {
      console.error('解析关系图文件失败:', error)
      return { data: null, corrupt: true }
    }
  } catch (error) {
    // 文件尚未创建属于正常情况
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { data: null, corrupt: false }
    }
    throw error
  }
}

/**
 * 保存关系图：先写临时文件，再原子重命名替换正式文件。
 * 同一路径的写入串行执行，失败时清理临时文件。
 */
export async function saveRelationsFile(
  novelPath: string,
  data: RelationsFile
): Promise<void> {
  const filePath = path.join(novelPath, RELATIONS_FILE_NAME)
  const previous = saveQueues.get(filePath) ?? Promise.resolve()

  const task = previous
    .catch(() => {})
    .then(async () => {
      const tempPath = `${filePath}.tmp`
      try {
        await fs.promises.writeFile(tempPath, JSON.stringify(data, null, 2), 'utf8')
        await fs.promises.rename(tempPath, filePath)
      } catch (error) {
        // 写入或重命名失败时清理临时文件，避免留下半成品
        await fs.promises.rm(tempPath, { force: true }).catch(() => {})
        throw error
      }
    })

  saveQueues.set(filePath, task.catch(() => {}))
  await task
}

/**
 * 备份损坏的关系图文件：重命名为 .relations.json.bak-<时间戳>。
 * 返回备份后的完整路径；原文件不存在时返回 null。
 */
export async function recoverRelationsFile(novelPath: string): Promise<string | null> {
  const filePath = path.join(novelPath, RELATIONS_FILE_NAME)
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)
  const backupPath = `${filePath}.bak-${stamp}`

  try {
    await fs.promises.rename(filePath, backupPath)
    return backupPath
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}
