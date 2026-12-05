import { app, dialog, ipcMain, protocol, shell } from 'electron'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { channels } from '../utils/channels'
import {
  PLUGIN_PERMISSIONS,
  PLUGIN_SCHEME,
  type PluginDescriptor,
  type PluginListResult,
  type PluginManifest,
  type PluginPermission,
  type PluginState
} from '../utils/plugins'

/** 默认插件目录名（位于应用数据目录下） */
const DEFAULT_PLUGIN_DIR_NAME = 'plugins'

/** 插件设置文件名 */
const PLUGIN_STATE_FILE = 'plugin-state.json'

/** 插件清单最大尺寸：防止异常大文件拖慢扫描 */
const MAX_MANIFEST_SIZE = 64 * 1024

/** 单个插件资源最大尺寸 */
const MAX_ASSET_SIZE = 20 * 1024 * 1024

/** 插件 id 规则：小写字母/数字开头，允许点、下划线、短横线 */
const PLUGIN_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/

/** 插件资源 MIME 类型 */
const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf'
}

/** 插件页面 CSP：禁止外部网络，仅允许插件自身资源与内联样式/脚本 */
const PLUGIN_CSP = [
  "default-src 'self' app-plugin: data:",
  "script-src 'self' 'unsafe-inline' app-plugin:",
  "style-src 'self' 'unsafe-inline' app-plugin:",
  "img-src 'self' data: app-plugin:",
  "font-src 'self' data: app-plugin:",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

/** 协议处理需要的最小插件信息 */
interface PluginProtocolEntry {
  directory: string
  entry: string
}

/** 插件 id → 目录缓存：由扫描结果维护，供自定义协议校验路径 */
let pluginDirectoryCache = new Map<string, PluginProtocolEntry>()

/** 默认插件目录 */
function getDefaultRoot(): string {
  return path.join(app.getPath('userData'), DEFAULT_PLUGIN_DIR_NAME)
}

/** 插件设置文件路径 */
function getStatePath(): string {
  return path.join(app.getPath('userData'), PLUGIN_STATE_FILE)
}

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 读取插件设置；损坏或缺失时返回空配置 */
async function readState(): Promise<PluginState> {
  try {
    const raw = await fs.readFile(getStatePath(), 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return { roots: [], enabled: {} }

    const roots = Array.isArray(parsed.roots)
      ? parsed.roots.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : []
    const enabled: Record<string, boolean> = {}
    if (isRecord(parsed.enabled)) {
      for (const [key, value] of Object.entries(parsed.enabled)) {
        if (typeof value === 'boolean') enabled[key] = value
      }
    }
    return { roots: [...new Set(roots)], enabled }
  } catch {
    return { roots: [], enabled: {} }
  }
}

/** 原子写入插件设置 */
async function writeState(state: PluginState): Promise<void> {
  const statePath = getStatePath()
  await fs.mkdir(path.dirname(statePath), { recursive: true })
  const tempPath = `${statePath}.tmp`
  await fs.writeFile(tempPath, JSON.stringify(state, null, 2), 'utf8')
  await fs.rename(tempPath, statePath)
}

/** 读取并校验插件清单；返回错误文本，校验通过返回 null */
function validateManifest(raw: unknown): { manifest?: PluginManifest; error?: string } {
  if (!isRecord(raw)) return { error: 'plugin.json 必须是对象' }

  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (!PLUGIN_ID_PATTERN.test(id)) {
    return { error: 'id 格式不合法，只能使用小写字母、数字、点、下划线和短横线' }
  }

  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  if (!name) return { error: '缺少插件名称 name' }

  const version = typeof raw.version === 'string' ? raw.version.trim() : ''
  if (!version) return { error: '缺少版本号 version' }

  const entry = typeof raw.entry === 'string' ? raw.entry.trim() : ''
  if (!entry) return { error: '缺少入口文件 entry' }

  const permissions: PluginPermission[] = []
  if (raw.permissions !== undefined) {
    if (!Array.isArray(raw.permissions)) return { error: 'permissions 必须是数组' }
    for (const item of raw.permissions) {
      if (
        typeof item !== 'string' ||
        !PLUGIN_PERMISSIONS.includes(item as PluginPermission)
      ) {
        return { error: `未知权限：${String(item)}` }
      }
      if (!permissions.includes(item as PluginPermission)) {
        permissions.push(item as PluginPermission)
      }
    }
  }

  return {
    manifest: {
      id,
      name: name.slice(0, 60),
      version: version.slice(0, 30),
      description: typeof raw.description === 'string' ? raw.description.slice(0, 200) : undefined,
      author: typeof raw.author === 'string' ? raw.author.slice(0, 60) : undefined,
      entry,
      permissions
    }
  }
}

/** 校验入口路径并返回真实路径；不允许绝对路径、.. 或符号链接跳出插件目录 */
async function resolveEntryPath(
  directory: string,
  entry: string
): Promise<{ entryPath?: string; entry?: string; error?: string }> {
  const normalized = entry.replace(/\\/g, '/')
  if (
    normalized.startsWith('/') ||
    path.isAbsolute(normalized) ||
    normalized.split('/').includes('..') ||
    normalized.includes('\0')
  ) {
    return { error: '入口路径不能是绝对路径或包含 ..' }
  }

  try {
    const realDirectory = await fs.realpath(directory)
    const candidate = path.resolve(realDirectory, normalized)
    const relative = path.relative(realDirectory, candidate)
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      return { error: '入口文件必须位于插件目录内' }
    }

    const realEntry = await fs.realpath(candidate)
    const realRelative = path.relative(realDirectory, realEntry)
    if (!realRelative || realRelative.startsWith('..') || path.isAbsolute(realRelative)) {
      return { error: '入口文件不能指向插件目录之外' }
    }

    const stat = await fs.stat(realEntry)
    if (!stat.isFile()) return { error: '入口不是文件' }
    return { entryPath: realEntry, entry: normalized }
  } catch {
    return { error: '入口文件不存在或无法访问' }
  }
}

/** 构造无效插件描述：管理器仍可展示错误 */
function createInvalidDescriptor(
  directory: string,
  fallbackName: string,
  error: string
): PluginDescriptor {
  return {
    id: `invalid:${directory}`,
    name: fallbackName,
    version: '-',
    permissions: [],
    directory,
    enabled: false,
    error
  }
}

/**
 * 读取单个插件目录。
 * 没有 plugin.json 时返回 null；清单或入口错误时返回带 error 的描述。
 */
async function loadPluginDirectory(
  directory: string,
  fallbackName: string,
  state: PluginState
): Promise<PluginDescriptor | null> {
  const manifestPath = path.join(directory, 'plugin.json')
  let rawText: string
  try {
    const stat = await fs.stat(manifestPath)
    if (!stat.isFile()) return null
    if (stat.size > MAX_MANIFEST_SIZE) {
      return createInvalidDescriptor(directory, fallbackName, 'plugin.json 文件过大')
    }
    rawText = await fs.readFile(manifestPath, 'utf8')
  } catch {
    return null
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return createInvalidDescriptor(directory, fallbackName, 'plugin.json 不是合法 JSON')
  }

  const validated = validateManifest(parsed)
  if (!validated.manifest) {
    return createInvalidDescriptor(directory, fallbackName, validated.error ?? '插件清单无效')
  }
  const manifest = validated.manifest

  const resolved = await resolveEntryPath(directory, manifest.entry)
  if (!resolved.entryPath || !resolved.entry) {
    return {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      author: manifest.author,
      permissions: manifest.permissions ?? [],
      directory,
      entry: manifest.entry,
      enabled: false,
      error: resolved.error ?? '入口文件无效'
    }
  }

  // 入口的 URL 路径按目录分段编码，支持带空格的文件名
  const entryPath = resolved.entry
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')

  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    description: manifest.description,
    author: manifest.author,
    permissions: manifest.permissions ?? [],
    directory,
    entry: resolved.entry,
    entryUrl: `${PLUGIN_SCHEME}://${manifest.id}/${entryPath}`,
    enabled: state.enabled[manifest.id] !== false
  }
}

/** 扫描单个根目录：既支持根目录本身是插件，也支持其子目录是插件 */
async function scanRoot(
  root: string,
  state: PluginState,
  result: PluginDescriptor[],
  seenIds: Set<string>
): Promise<void> {
  let entries
  try {
    entries = await fs.readdir(root, { withFileTypes: true })
  } catch {
    return
  }

  // 根目录本身带 plugin.json 时，把它当作一个插件
  const direct = await loadPluginDirectory(root, path.basename(root), state)
  if (direct && !seenIds.has(direct.id)) {
    seenIds.add(direct.id)
    result.push(direct)
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const directory = path.join(root, entry.name)
    const descriptor = await loadPluginDirectory(directory, entry.name, state)
    if (!descriptor || seenIds.has(descriptor.id)) continue
    seenIds.add(descriptor.id)
    result.push(descriptor)
  }
}

/** 扫描所有插件并刷新协议缓存 */
async function scanPlugins(): Promise<PluginListResult> {
  const state = await readState()
  const defaultRoot = getDefaultRoot()
  // 默认目录不存在时自动创建，方便用户直接放入插件
  await fs.mkdir(defaultRoot, { recursive: true }).catch(() => undefined)

  const roots = [defaultRoot, ...state.roots]
  const uniqueRoots = [...new Set(roots.map((root) => path.resolve(root)))]
  const plugins: PluginDescriptor[] = []
  const seenIds = new Set<string>()
  const cache = new Map<string, PluginProtocolEntry>()

  for (const root of uniqueRoots) {
    await scanRoot(root, state, plugins, seenIds)
  }

  // 只缓存有效插件，协议处理时按 id 定位目录
  for (const plugin of plugins) {
    if (plugin.error || !plugin.entry) continue
    cache.set(plugin.id, { directory: plugin.directory, entry: plugin.entry })
  }
  pluginDirectoryCache = cache

  return {
    plugins,
    roots: uniqueRoots,
    defaultRoot
  }
}

/** 列出插件与目录 */
export async function listPlugins(): Promise<PluginListResult> {
  return scanPlugins()
}

/** 设置插件启用状态 */
export async function setPluginEnabled(
  pluginId: string,
  enabled: boolean
): Promise<PluginListResult> {
  const before = await scanPlugins()
  if (!before.plugins.some((plugin) => plugin.id === pluginId && !plugin.error)) {
    throw new Error('插件不存在或不可用')
  }

  const state = await readState()
  state.enabled[pluginId] = enabled
  await writeState(state)
  return scanPlugins()
}

/** 添加外部插件目录 */
export async function addPluginRoot(directory: string): Promise<PluginListResult> {
  let resolved: string
  try {
    resolved = await fs.realpath(directory)
    const stat = await fs.stat(resolved)
    if (!stat.isDirectory()) throw new Error('不是目录')
  } catch {
    throw new Error('插件目录不存在或无法访问')
  }

  if (resolved === (await fs.realpath(getDefaultRoot()).catch(() => getDefaultRoot()))) {
    return scanPlugins()
  }

  const state = await readState()
  if (!state.roots.includes(resolved)) {
    state.roots.push(resolved)
    await writeState(state)
  }
  return scanPlugins()
}

/** 移除外部插件目录；默认目录不可移除 */
export async function removePluginRoot(directory: string): Promise<PluginListResult> {
  const state = await readState()
  const target = path.resolve(directory)
  const nextRoots = state.roots.filter((root) => path.resolve(root) !== target)
  if (nextRoots.length !== state.roots.length) {
    state.roots = nextRoots
    await writeState(state)
  }
  return scanPlugins()
}

/** 打开插件目录（只允许默认目录或已配置的外部目录） */
export async function openPluginDirectory(directory?: string): Promise<void> {
  const state = await readState()
  const allowed = [getDefaultRoot(), ...state.roots].map((root) => path.resolve(root))
  const target = directory ? path.resolve(directory) : getDefaultRoot()
  // 允许打开插件根目录，以及根目录下的具体插件目录
  const isAllowed = allowed.some(
    (root) => target === root || target.startsWith(`${root}${path.sep}`)
  )
  if (!isAllowed) {
    throw new Error('只能打开已配置的插件目录')
  }

  await fs.mkdir(target, { recursive: true })
  const error = await shell.openPath(target)
  if (error) throw new Error(error)
}

/** 注册插件协议（必须在 app ready 之前调用） */
export function registerPluginScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: PLUGIN_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true
      }
    }
  ])
}

/** 构造协议错误响应 */
function textResponse(message: string, status: number): Response {
  return new Response(message, {
    status,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store'
    }
  })
}

/** 注册自定义协议处理器：按插件 id 提供目录内资源 */
export function registerPluginProtocol(): void {
  protocol.handle(PLUGIN_SCHEME, async (request) => {
    try {
      const url = new URL(request.url)
      const pluginId = decodeURIComponent(url.hostname)
      let info = pluginDirectoryCache.get(pluginId)

      // 缓存未命中时重新扫描，兼容直接刷新插件页面的情况
      if (!info) {
        await scanPlugins()
        info = pluginDirectoryCache.get(pluginId)
      }
      if (!info) return textResponse('插件不存在', 404)

      const rawPath = decodeURIComponent(url.pathname).replace(/^\/+/, '')
      const relative = rawPath || info.entry
      if (relative.includes('\0') || relative.split('/').includes('..')) {
        return textResponse('非法路径', 400)
      }

      const directory = await fs.realpath(info.directory)
      const filePath = path.resolve(directory, relative)
      const relativeToDirectory = path.relative(directory, filePath)
      if (
        !relativeToDirectory ||
        relativeToDirectory.startsWith('..') ||
        path.isAbsolute(relativeToDirectory)
      ) {
        return textResponse('禁止访问插件目录之外的资源', 403)
      }

      const realPath = await fs.realpath(filePath).catch(() => null)
      if (!realPath) return textResponse('资源不存在', 404)
      const realRelative = path.relative(directory, realPath)
      if (!realRelative || realRelative.startsWith('..') || path.isAbsolute(realRelative)) {
        return textResponse('禁止访问插件目录之外的资源', 403)
      }

      const stat = await fs.stat(realPath)
      if (!stat.isFile()) return textResponse('资源不存在', 404)
      if (stat.size > MAX_ASSET_SIZE) return textResponse('资源文件过大', 413)

      const data = await fs.readFile(realPath)
      const extension = path.extname(realPath).toLowerCase()
      const contentType = MIME_TYPES[extension] ?? 'application/octet-stream'
      const headers: Record<string, string> = {
        'content-type': contentType,
        'cache-control': 'no-store',
        'access-control-allow-origin': '*',
        'x-content-type-options': 'nosniff'
      }
      // 只对 HTML 注入 CSP；其他资源由页面继承
      if (extension === '.html' || extension === '.htm') {
        headers['content-security-policy'] = PLUGIN_CSP
      }

      return new Response(data, { headers })
    } catch (error) {
      console.error('插件资源加载失败:', error)
      return textResponse('插件资源加载失败', 500)
    }
  })
}

/** 注册插件相关 IPC；应在 app ready 后调用一次 */
export function registerPluginIpc(): void {
  ipcMain.handle(channels.PLUGINS_LIST, (): Promise<PluginListResult> => listPlugins())

  ipcMain.handle(
    channels.PLUGINS_SET_ENABLED,
    (_event, pluginId: unknown, enabled: unknown): Promise<PluginListResult> => {
      if (typeof pluginId !== 'string' || typeof enabled !== 'boolean') {
        throw new Error('参数不合法')
      }
      return setPluginEnabled(pluginId, enabled)
    }
  )

  ipcMain.handle(
    channels.PLUGINS_ADD_ROOT,
    async (): Promise<PluginListResult | null> => {
      const result = await dialog.showOpenDialog({
        properties: ['openDirectory', 'createDirectory'],
        title: '选择插件目录'
      })
      if (result.canceled || !result.filePaths[0]) return null
      await addPluginRoot(result.filePaths[0])
      return listPlugins()
    }
  )

  ipcMain.handle(
    channels.PLUGINS_REMOVE_ROOT,
    (_event, directory: unknown): Promise<PluginListResult> => {
      if (typeof directory !== 'string' || !directory) {
        throw new Error('参数不合法')
      }
      return removePluginRoot(directory)
    }
  )

  ipcMain.handle(
    channels.PLUGINS_OPEN_DIRECTORY,
    async (_event, directory: unknown): Promise<void> => {
      if (directory !== undefined && typeof directory !== 'string') {
        throw new Error('参数不合法')
      }
      await openPluginDirectory(directory)
    }
  )
}
