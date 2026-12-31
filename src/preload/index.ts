import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type { FileTreeDataNode } from '../utils/file-tree'
import { channels } from '../utils/channels'
import type { ExportNovelPayload, ExportResult } from '../utils/novel-export'
import type { WorkspaceState } from '../utils/workspace'
import type { EditorSettings } from '../utils/editor-settings'
import type { AppSettings } from '../utils/app-settings'

/** Local Font Access API 的字体条目（Chromium queryLocalFonts 返回项） */
interface LocalFontData {
  fullName?: string
  family?: string
  postscriptName?: string
}

// FontData 可能不在当前 TS lib 中：按结构声明全局类型，供 queryLocalFonts 直接调用
declare global {
  interface Window {
    queryLocalFonts?: () => Promise<unknown[]>
  }
}
import type { EditorContextMenuPayload } from '../utils/editor-context-menu'
import type { LoreFile } from '../utils/lore'
import type {
  LoreAICompleteRequest,
  LoreAICompleteResult,
  LoreAIExtractRequest,
  LoreAIExtractResult,
  LoreAIModelListRequest,
  LoreAIModelListResult,
  LoreAISaveSettingsResult,
  LoreAISettings,
  LoreAISettingsMutation,
  LoreAIProxyResolveResult,
  LoreAIProxyTestRequest,
  LoreAIProxyTestResult
} from '../utils/lore-ai'
import type { LoreAvatarResult } from '../utils/lore-avatar'
import type {
  ExportRelationsImagePayload,
  ExportRelationsImageResult,
  ReadRelationsResult,
  RelationsFile
} from '../utils/relations'
import type {
  AIWritingStreamEvent,
  AIWritingStreamRequest,
  AIWritingStreamStartResult,
  AIWritingToolConfirmRequest
} from '../utils/ai-writing'
import type { PluginListResult } from '../utils/plugins'
import type { UpdateStatus } from '../utils/updater'

export interface IElectronWindowAPI {
  getDirectoryTree: (directoryPath: string) => Promise<FileTreeDataNode | undefined>
  saveFile: (filePath: string, content: string) => Promise<void>
  readFile: (filePath: string) => Promise<string>
  // 设定库：读取/保存工作区根目录的 .lore 文件
  readLore: (workspacePath: string) => Promise<LoreFile | null>
  saveLore: (workspacePath: string, lore: LoreFile) => Promise<void>
  // 设定头像：由主进程读取工作区图片并转 data URL
  readLoreAvatar: (workspacePath: string, avatar: string) => Promise<LoreAvatarResult>
  // 关系图：读取/保存小说目录下的 .relations.json，以及损坏备份与 PNG 导出
  readRelations: (novelPath: string) => Promise<ReadRelationsResult>
  saveRelations: (novelPath: string, data: RelationsFile) => Promise<void>
  recoverRelations: (novelPath: string) => Promise<string | null>
  exportRelationsImage: (payload: ExportRelationsImagePayload) => Promise<ExportRelationsImageResult>
  // AI 设定提取：读取设置 + 配置/提示词变更
  getLoreAISettings: () => Promise<LoreAISettings>
  updateLoreAISettings: (mutation: LoreAISettingsMutation) => Promise<LoreAISaveSettingsResult>
  // 扫描提供商模型列表，供配置中勾选启用
  listAIModels: (request: LoreAIModelListRequest) => Promise<LoreAIModelListResult>
  // 测试代理连通性（可携带尚未保存的配置）
  testLoreAIProxy: (request: LoreAIProxyTestRequest) => Promise<LoreAIProxyTestResult>
  // 读取系统代理，仅用于填充表单
  resolveSystemProxy: (targetUrl?: string) => Promise<LoreAIProxyResolveResult>
  extractLoreWithAI: (request: LoreAIExtractRequest) => Promise<LoreAIExtractResult>
  completeLoreWithAI: (request: LoreAICompleteRequest) => Promise<LoreAICompleteResult>
  // AI 写作：流式生成、取消与事件订阅
  startWritingStream: (request: AIWritingStreamRequest) => Promise<AIWritingStreamStartResult>
  cancelWritingStream: (requestId: string) => Promise<void>
  // 动作类工具确认结果回传主进程，唤醒等待中的 Agent 循环
  confirmWritingTool: (request: AIWritingToolConfirmRequest) => Promise<void>
  onWritingStreamEvent: (callback: (event: AIWritingStreamEvent) => void) => () => void
  openDirectoryDialog: () => Promise<string | undefined>
  // 工作区历史：由主进程持久化，dev / preview / 打包版共享
  getWorkspaceState: () => Promise<WorkspaceState>
  rememberWorkspace: (workspacePath: string) => Promise<WorkspaceState>
  removeWorkspace: (workspacePath: string) => Promise<WorkspaceState>
  clearWorkspaceHistory: () => Promise<WorkspaceState>
  importWorkspaceState: (state: WorkspaceState) => Promise<WorkspaceState>
  // 编辑器偏好：AI 行内提示开关与自定义提示词
  getEditorSettings: () => Promise<EditorSettings>
  saveEditorSettings: (patch: EditorSettings) => Promise<EditorSettings>
  createDirectory: (parentPath: string, dirName: string) => Promise<string | undefined>
  createFile: (parentPath: string, fileName: string, content?: string) => Promise<string | undefined>
  deletePath: (targetPath: string) => Promise<boolean>
  renamePath: (oldPath: string, newName: string) => Promise<string | undefined>
  openPath: (targetPath: string) => Promise<void>
  getParentPath: (filePath: string) => Promise<string | undefined>
  // 章节相关
  checkChapterFolder: (folderPath: string) => Promise<{ isChapterFolder: boolean; chapterFilePath?: string }>
  getChapterFiles: (folderPath: string) => Promise<string[]>
  createNovel: (parentPath: string, novelName: string) => Promise<string | undefined>
  updateChapterFile: (chapterFilePath: string, content: string) => Promise<boolean>
  addChapter: (novelPath: string, chapterTitle: string, insertIndex?: number) => Promise<{ filePath: string; index: number } | undefined>
  deleteChapter: (novelPath: string, chapterFile: string) => Promise<boolean>
  readChapters: (chapterInfos: { file: string; novelPath: string }[]) => Promise<{ file: string; content: string }[]>
  uploadCover: (novelPath: string, fileName: string, file: File) => Promise<string | false>
  readImageBase64: (novelPath: string, relativePath: string) => Promise<string | false>
  // 导出小说
  exportNovel: (payload: ExportNovelPayload) => Promise<ExportResult>
  // 窗口命令：重新加载 / 切换全屏 / 开发者工具
  windowCommand: (command: 'reload' | 'toggle-fullscreen' | 'toggle-devtools') => Promise<void>
  // 应用命令：退出 / 获取版本号
  appCommand: (command: 'quit' | 'version') => Promise<string | undefined>
  // 主题：同步原生窗口边框与菜单的明暗外观
  setNativeTheme: (theme: 'light' | 'dark') => Promise<void>
  // 编辑器右键菜单：由主进程弹出原生菜单，创建资料的结果通过事件回传
  showEditorContextMenu: (payload: EditorContextMenuPayload) => void
  onCreateLoreFromSelection: (callback: (text: string) => void) => () => void
  // 关窗保护：监听主进程的关闭请求（含来源），返回取消监听函数
  onCloseRequested: (callback: (reason: 'window' | 'quit') => void) => () => void
  // macOS 原生菜单命令：主进程把菜单 key 转发给渲染层处理
  onMenuCommand: (callback: (key: string) => void) => () => void
  // 确认可以关闭窗口（未保存内容已处理）
  confirmClose: () => Promise<void>
  // 取消本次关闭（用户选择留在应用）
  cancelClose: () => Promise<void>
  // 插件：扫描、启用状态与外部目录管理
  listPlugins: () => Promise<PluginListResult>
  setPluginEnabled: (pluginId: string, enabled: boolean) => Promise<PluginListResult>
  addPluginRoot: () => Promise<PluginListResult | null>
  removePluginRoot: (directory: string) => Promise<PluginListResult>
  openPluginDirectory: (directory?: string) => Promise<void>
  // 在线更新：检查 / 下载 / 安装 / 打开发布页，以及状态订阅
  getUpdateStatus: () => Promise<UpdateStatus>
  checkForUpdates: () => Promise<void>
  downloadUpdate: () => Promise<void>
  installUpdate: () => Promise<void>
  openReleasesPage: () => Promise<void>
  onUpdateStatus: (callback: (status: UpdateStatus) => void) => () => void
  // 软件设置：独立设置窗口与跨窗口广播
  openAppSettings: () => Promise<void>
  getAppSettings: () => Promise<AppSettings>
  saveAppSettings: (patch: AppSettings) => Promise<AppSettings>
  onAppSettingsChanged: (callback: (settings: AppSettings) => void) => () => void
  // 本地字体枚举：包装一层避免 contextBridge 丢失 receiver 抛 Illegal invocation
  queryLocalFonts: () => Promise<LocalFontData[]>
}
// Custom APIs for renderer
const api: IElectronWindowAPI = {
  getDirectoryTree: (directoryPath: string): Promise<FileTreeDataNode | undefined> => {
    return ipcRenderer.invoke(channels.GET_DIRECTORY_TREE, directoryPath)
  },
  // 保存文件
  saveFile: (filePath: string, content: string): Promise<void> => {
    return ipcRenderer.invoke(channels.SAVE_FILE, filePath, content)
  },
  readFile: (filePath: string): Promise<string> => {
    return ipcRenderer.invoke(channels.READ_FILE, filePath)
  },
  // 读取工作区共享设定库
  readLore: (workspacePath: string): Promise<LoreFile | null> => {
    return ipcRenderer.invoke(channels.READ_LORE, workspacePath)
  },
  // 保存工作区共享设定库
  saveLore: (workspacePath: string, lore: LoreFile): Promise<void> => {
    return ipcRenderer.invoke(channels.SAVE_LORE, workspacePath, lore)
  },
  // 读取设定头像（本地图片转 data URL）
  readLoreAvatar: (workspacePath: string, avatar: string): Promise<LoreAvatarResult> => {
    return ipcRenderer.invoke(channels.READ_LORE_AVATAR, { workspacePath, avatar })
  },
  // 读取小说关系图
  readRelations: (novelPath: string): Promise<ReadRelationsResult> => {
    return ipcRenderer.invoke(channels.READ_RELATIONS, novelPath)
  },
  // 保存小说关系图
  saveRelations: (novelPath: string, data: RelationsFile): Promise<void> => {
    return ipcRenderer.invoke(channels.SAVE_RELATIONS, novelPath, data)
  },
  // 备份损坏的关系图文件
  recoverRelations: (novelPath: string): Promise<string | null> => {
    return ipcRenderer.invoke(channels.RECOVER_RELATIONS, novelPath)
  },
  // 导出关系图 PNG
  exportRelationsImage: (
    payload: ExportRelationsImagePayload
  ): Promise<ExportRelationsImageResult> => {
    return ipcRenderer.invoke(channels.EXPORT_RELATIONS_IMAGE, payload)
  },
  // AI 设置（不含密钥明文）
  getLoreAISettings: (): Promise<LoreAISettings> => {
    return ipcRenderer.invoke(channels.LORE_AI_GET_SETTINGS)
  },
  // 提交配置/提示词变更，主进程校验后返回最新设置
  updateLoreAISettings: (mutation: LoreAISettingsMutation): Promise<LoreAISaveSettingsResult> => {
    return ipcRenderer.invoke(channels.LORE_AI_SAVE_SETTINGS, mutation)
  },
  // 扫描提供商提供的模型列表
  listAIModels: (request: LoreAIModelListRequest): Promise<LoreAIModelListResult> => {
    return ipcRenderer.invoke(channels.LORE_AI_LIST_MODELS, request)
  },
  // 测试代理连通性
  testLoreAIProxy: (request: LoreAIProxyTestRequest): Promise<LoreAIProxyTestResult> => {
    return ipcRenderer.invoke(channels.LORE_AI_PROXY_TEST, request)
  },
  // 读取系统代理配置
  resolveSystemProxy: (targetUrl?: string): Promise<LoreAIProxyResolveResult> => {
    return ipcRenderer.invoke(channels.LORE_AI_PROXY_RESOLVE, targetUrl)
  },
  // 从章节文本提取设定候选
  extractLoreWithAI: (request: LoreAIExtractRequest): Promise<LoreAIExtractResult> => {
    return ipcRenderer.invoke(channels.LORE_AI_EXTRACT, request)
  },
  // AI 补全单个设定（别名/简介/详情）
  completeLoreWithAI: (request: LoreAICompleteRequest): Promise<LoreAICompleteResult> => {
    return ipcRenderer.invoke(channels.LORE_AI_COMPLETE, request)
  },
  // AI 写作：开始流式生成，返回是否受理；内容通过事件推送
  startWritingStream: (request: AIWritingStreamRequest): Promise<AIWritingStreamStartResult> => {
    return ipcRenderer.invoke(channels.AI_WRITING_STREAM, request)
  },
  // AI 写作：请求停止生成
  cancelWritingStream: (requestId: string): Promise<void> => {
    return ipcRenderer.invoke(channels.AI_WRITING_CANCEL, requestId)
  },
  // AI 写作：回传动作工具的用户确认结果
  confirmWritingTool: (request: AIWritingToolConfirmRequest): Promise<void> => {
    return ipcRenderer.invoke(channels.AI_WRITING_TOOL_CONFIRM, request)
  },
  // 订阅写作流事件，返回取消订阅函数
  onWritingStreamEvent: (callback: (event: AIWritingStreamEvent) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: AIWritingStreamEvent): void =>
      callback(payload)
    ipcRenderer.on(channels.AI_WRITING_STREAM_EVENT, listener)
    return (): void => {
      ipcRenderer.removeListener(channels.AI_WRITING_STREAM_EVENT, listener)
    }
  },
  // 打开目录选择对话框
  openDirectoryDialog: (): Promise<string | undefined> => {
    return ipcRenderer.invoke(channels.OPEN_DIRECTORY_DIALOG)
  },
  // 工作区历史：读取与更新都走主进程，避免 localStorage 按来源隔离
  getWorkspaceState: (): Promise<WorkspaceState> => {
    return ipcRenderer.invoke(channels.WORKSPACE_GET_STATE)
  },
  rememberWorkspace: (workspacePath: string): Promise<WorkspaceState> => {
    return ipcRenderer.invoke(channels.WORKSPACE_REMEMBER, workspacePath)
  },
  removeWorkspace: (workspacePath: string): Promise<WorkspaceState> => {
    return ipcRenderer.invoke(channels.WORKSPACE_REMOVE, workspacePath)
  },
  clearWorkspaceHistory: (): Promise<WorkspaceState> => {
    return ipcRenderer.invoke(channels.WORKSPACE_CLEAR)
  },
  importWorkspaceState: (state: WorkspaceState): Promise<WorkspaceState> => {
    return ipcRenderer.invoke(channels.WORKSPACE_IMPORT, state)
  },
  getEditorSettings: (): Promise<EditorSettings> => {
    return ipcRenderer.invoke(channels.EDITOR_SETTINGS_GET)
  },
  saveEditorSettings: (patch: EditorSettings): Promise<EditorSettings> => {
    return ipcRenderer.invoke(channels.EDITOR_SETTINGS_SAVE, patch)
  },
  openAppSettings: (): Promise<void> => {
    return ipcRenderer.invoke(channels.APP_SETTINGS_OPEN)
  },
  getAppSettings: (): Promise<AppSettings> => {
    return ipcRenderer.invoke(channels.APP_SETTINGS_GET)
  },
  saveAppSettings: (patch: AppSettings): Promise<AppSettings> => {
    return ipcRenderer.invoke(channels.APP_SETTINGS_SAVE, patch)
  },
  onAppSettingsChanged: (callback: (settings: AppSettings) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, settings: AppSettings): void =>
      callback(settings)
    ipcRenderer.on(channels.APP_SETTINGS_CHANGED, listener)
    return () => {
      ipcRenderer.removeListener(channels.APP_SETTINGS_CHANGED, listener)
    }
  },
  queryLocalFonts: (): Promise<LocalFontData[]> => {
    return (window.queryLocalFonts?.() ?? Promise.resolve([])) as Promise<LocalFontData[]>
  },
  // 创建目录
  createDirectory: (parentPath: string, dirName: string): Promise<string | undefined> => {
    return ipcRenderer.invoke('create-directory', parentPath, dirName)
  },
  // 创建文件
  createFile: (parentPath: string, fileName: string, content?: string): Promise<string | undefined> => {
    return ipcRenderer.invoke('create-file', parentPath, fileName, content)
  },
  // 删除文件或目录
  deletePath: (targetPath: string): Promise<boolean> => {
    return ipcRenderer.invoke('delete-path', targetPath)
  },
  // 重命名文件或目录
  renamePath: (oldPath: string, newName: string): Promise<string | undefined> => {
    return ipcRenderer.invoke('rename-path', oldPath, newName)
  },
  // 打开路径
  openPath: (targetPath: string): Promise<void> => {
    return ipcRenderer.invoke('open-path', targetPath)
  },
  // 获取父目录路径
  getParentPath: (filePath: string): Promise<string | undefined> => {
    return ipcRenderer.invoke('get-parent-path', filePath)
  },
  // 检查是否为章节文件夹
  checkChapterFolder: (folderPath: string): Promise<{ isChapterFolder: boolean; chapterFilePath?: string }> => {
    return ipcRenderer.invoke('check-chapter-folder', folderPath)
  },
  // 获取章节文件列表
  getChapterFiles: (folderPath: string): Promise<string[]> => {
    return ipcRenderer.invoke('get-chapter-files', folderPath)
  },
  // 创建新小说
  createNovel: (parentPath: string, novelName: string): Promise<string | undefined> => {
    return ipcRenderer.invoke('create-novel', parentPath, novelName)
  },
  // 更新 .chapter 文件
  updateChapterFile: (chapterFilePath: string, content: string): Promise<boolean> => {
    return ipcRenderer.invoke('update-chapter-file', chapterFilePath, content)
  },
  // 添加章节
  addChapter: (novelPath: string, chapterTitle: string, insertIndex?: number): Promise<{ filePath: string; index: number } | undefined> => {
    return ipcRenderer.invoke('add-chapter', novelPath, chapterTitle, insertIndex)
  },
  // 删除章节
  deleteChapter: (novelPath: string, chapterFile: string): Promise<boolean> => {
    return ipcRenderer.invoke('delete-chapter', novelPath, chapterFile)
  },
  // 读取多个章节
  readChapters: (chapterInfos: { file: string; novelPath: string }[]): Promise<{ file: string; content: string }[]> => {
    return ipcRenderer.invoke('read-chapters', chapterInfos)
  },
  // 上传封面
  uploadCover: async (novelPath: string, fileName: string, file: File): Promise<string | false> => {
    const arrayBuffer = await file.arrayBuffer()
    const data = Array.from(new Uint8Array(arrayBuffer))
    return ipcRenderer.invoke('upload-cover', novelPath, fileName, { type: file.type, data })
  },
  // 读取图片并返回 base64
  readImageBase64: (novelPath: string, relativePath: string): Promise<string | false> => {
    return ipcRenderer.invoke('read-image-base64', novelPath, relativePath)
  },
  // 导出小说（Markdown / TXT / DOCX）
  exportNovel: (payload: ExportNovelPayload): Promise<ExportResult> => {
    return ipcRenderer.invoke('export-novel', payload)
  },
  // 窗口命令
  windowCommand: (command: 'reload' | 'toggle-fullscreen' | 'toggle-devtools'): Promise<void> => {
    return ipcRenderer.invoke('window-command', command)
  },
  // 应用命令
  appCommand: (command: 'quit' | 'version'): Promise<string | undefined> => {
    return ipcRenderer.invoke('app-command', command)
  },
  // 同步原生窗口主题
  setNativeTheme: (theme: 'light' | 'dark'): Promise<void> => {
    return ipcRenderer.invoke(channels.SET_NATIVE_THEME, theme)
  },
  // 编辑器右键菜单：只发送请求，菜单项点击结果由主进程事件回传
  showEditorContextMenu: (payload: EditorContextMenuPayload): void => {
    ipcRenderer.send(channels.EDITOR_CONTEXT_MENU, payload)
  },
  // 监听“从选中文本创建资料”的菜单点击
  onCreateLoreFromSelection: (callback: (text: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, text: string): void => callback(text)
    ipcRenderer.on(channels.EDITOR_CREATE_LORE, listener)
    return (): void => {
      ipcRenderer.removeListener(channels.EDITOR_CREATE_LORE, listener)
    }
  },
  // 监听主进程的关窗请求（区分关闭窗口 / 退出应用）
  onCloseRequested: (callback: (reason: 'window' | 'quit') => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, reason: 'window' | 'quit'): void =>
      callback(reason)
    ipcRenderer.on('app:close-requested', listener)
    return (): void => {
      ipcRenderer.removeListener('app:close-requested', listener)
    }
  },
  // 监听 macOS 原生菜单命令
  onMenuCommand: (callback: (key: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, key: string): void => callback(key)
    ipcRenderer.on('app:menu-command', listener)
    return (): void => {
      ipcRenderer.removeListener('app:menu-command', listener)
    }
  },
  // 确认关闭窗口
  confirmClose: (): Promise<void> => {
    return ipcRenderer.invoke('app:confirm-close')
  },
  // 取消关闭窗口
  cancelClose: (): Promise<void> => {
    return ipcRenderer.invoke('app:cancel-close')
  },
  // 插件：扫描
  listPlugins: (): Promise<PluginListResult> => {
    return ipcRenderer.invoke(channels.PLUGINS_LIST)
  },
  // 插件：启用/禁用
  setPluginEnabled: (pluginId: string, enabled: boolean): Promise<PluginListResult> => {
    return ipcRenderer.invoke(channels.PLUGINS_SET_ENABLED, pluginId, enabled)
  },
  // 插件：选择并添加外部目录
  addPluginRoot: (): Promise<PluginListResult | null> => {
    return ipcRenderer.invoke(channels.PLUGINS_ADD_ROOT)
  },
  // 插件：移除外部目录
  removePluginRoot: (directory: string): Promise<PluginListResult> => {
    return ipcRenderer.invoke(channels.PLUGINS_REMOVE_ROOT, directory)
  },
  // 插件：在系统文件管理器中打开目录
  openPluginDirectory: (directory?: string): Promise<void> => {
    return ipcRenderer.invoke(channels.PLUGINS_OPEN_DIRECTORY, directory)
  },
  // 在线更新：读取当前状态（页面刷新后恢复提示）
  getUpdateStatus: (): Promise<UpdateStatus> => {
    return ipcRenderer.invoke(channels.UPDATE_GET_STATUS)
  },
  // 在线更新：手动检查
  checkForUpdates: (): Promise<void> => {
    return ipcRenderer.invoke(channels.UPDATE_CHECK)
  },
  // 在线更新：下载（macOS 由主进程改为打开发布页）
  downloadUpdate: (): Promise<void> => {
    return ipcRenderer.invoke(channels.UPDATE_DOWNLOAD)
  },
  // 在线更新：退出并安装
  installUpdate: (): Promise<void> => {
    return ipcRenderer.invoke(channels.UPDATE_INSTALL)
  },
  // 在线更新：打开发布页手动下载
  openReleasesPage: (): Promise<void> => {
    return ipcRenderer.invoke(channels.UPDATE_OPEN_RELEASES)
  },
  // 在线更新：订阅主进程推送的状态，返回取消订阅函数
  onUpdateStatus: (callback: (status: UpdateStatus) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: UpdateStatus): void =>
      callback(status)
    ipcRenderer.on(channels.UPDATE_STATUS, listener)
    return (): void => {
      ipcRenderer.removeListener(channels.UPDATE_STATUS, listener)
    }
  }
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
