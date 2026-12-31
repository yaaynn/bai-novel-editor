import { app, shell, BrowserWindow, ipcMain, dialog, Menu, nativeTheme, session } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import { join } from 'path'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { channels } from '../utils/channels'
import type { FileTreeDataNode } from '../utils/file-tree'
import {
  appMenus,
  AppMenuKeys,
  APP_DISPLAY_NAME,
  type AppMenuItem
} from '../utils/app-menus'
import { exportNovel } from './exporter'
import type { ExportNovelPayload, ExportResult } from '../utils/novel-export'
import { LORE_FILE_NAME, type LoreFile } from '../utils/lore'
import {
  cancelAIWritingStream,
  completeLoreEntity,
  extractLoreCandidates,
  getLoreAISettings,
  initializeAIProxy,
  listAIModels,
  resolveAIWritingToolConfirm,
  resolveLoreAIProxyFromSystem,
  startAIWritingStream,
  testLoreAIProxy,
  updateLoreAISettings
} from './lore-ai'
import {
  clearWorkspaceHistory,
  getWorkspaceState,
  importWorkspaceState,
  rememberWorkspace,
  removeWorkspace
} from './workspace-store'
import { getEditorSettings, saveEditorSettings } from './editor-settings'
import { getAppSettings, saveAppSettings } from './app-settings'
import type { AppSettings } from '../utils/app-settings'
import { registerEditorContextMenuIpc } from './editor-context-menu'
import type { EditorSettings } from '../utils/editor-settings'
import {
  readRelationsFile,
  recoverRelationsFile,
  saveRelationsFile
} from './relations'
import type {
  ExportRelationsImagePayload,
  ExportRelationsImageResult,
  ReadRelationsResult,
  RelationsFile
} from '../utils/relations'
import type { WorkspaceState } from '../utils/workspace'
import type {
  LoreAICompleteRequest,
  LoreAIExtractRequest,
  LoreAIModelListRequest,
  LoreAIProxyTestRequest,
  LoreAISettingsMutation
} from '../utils/lore-ai'
import type { AIWritingStreamRequest, AIWritingToolConfirmRequest } from '../utils/ai-writing'
import { readLoreAvatar } from './lore-avatar'
import type { LoreAvatarRequest } from '../utils/lore-avatar'
import * as fs from 'node:fs'
import * as path from 'node:path'
import chokidar, { type FSWatcher } from 'chokidar'
import {
  registerPluginIpc,
  registerPluginProtocol,
  registerPluginScheme
} from './plugins'
import { PLUGIN_SCHEME } from '../utils/plugins'
import { initializeUpdater, isInstallingUpdate } from './updater'

// 插件资源协议必须在 app ready 之前注册
registerPluginScheme()

// E2E 测试可通过环境变量指定独立的数据目录，避免测试读写日常使用的真实数据
if (process.env['NOVEL_EDITOR_USER_DATA']) {
  app.setPath('userData', process.env['NOVEL_EDITOR_USER_DATA'])
}

// 关窗保护：渲染层确认未保存内容处理完毕后，才允许窗口真正关闭
let allowWindowClose = false
// 记录本次关闭是否来自“退出应用”（菜单退出 / Cmd+Q），关闭窗口后需要继续退出
let quitRequested = false

/**
 * 把共享菜单配置转换为 macOS 原生菜单。
 * 业务菜单项通过 IPC 交给渲染层，复用界面菜单同一套命令处理逻辑；
 * 编辑类系统角色（撤销/复制/粘贴等）由 Electron/Main 直接处理。
 */
function buildApplicationMenu(): Menu {
  // 向当前窗口发送菜单命令；窗口不存在时忽略（应用菜单里的系统项仍可用）
  const sendMenuCommand = (key: string): void => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    win?.webContents.send('app:menu-command', key)
  }

  // 单个共享菜单项转换为 Electron 原生菜单项
  const toNativeItem = (item: AppMenuItem): MenuItemConstructorOptions => {
    if (item.type === 'separator') {
      return { type: 'separator' }
    }

    // 系统角色交给 Electron 原生处理，保证输入框内撤销/复制/粘贴等能力正常
    if (item.role) {
      return {
        label: item.label,
        role: item.role as MenuItemConstructorOptions['role']
      }
    }

    // 退出走主进程 app.quit()，这样没有窗口时也能正常退出（仍会触发未保存保护）
    if (item.key === AppMenuKeys.quit) {
      return {
        label: item.label,
        accelerator: item.accelerator,
        click: () => app.quit()
      }
    }

    // 软件设置在主进程直接开窗：设置窗口聚焦时 sendMenuCommand 会落空
    if (item.key === AppMenuKeys.appSettings) {
      return {
        label: item.label,
        accelerator: item.accelerator,
        click: () => openAppSettings()
      }
    }

    return {
      label: item.label,
      accelerator: item.accelerator,
      click: () => sendMenuCommand(item.key)
    }
  }

  const template: MenuItemConstructorOptions[] = [
    // macOS 应用菜单：关于、服务、隐藏、退出等系统标准位置
    {
      label: APP_DISPLAY_NAME,
      submenu: [
        {
          label: `关于 ${APP_DISPLAY_NAME}`,
          click: () => sendMenuCommand(AppMenuKeys.about)
        },
        { type: 'separator' },
        { role: 'services', label: '服务' },
        { type: 'separator' },
        { role: 'hide', label: `隐藏 ${APP_DISPLAY_NAME}` },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '全部显示' },
        { type: 'separator' },
        { role: 'quit', label: `退出 ${APP_DISPLAY_NAME}` }
      ]
    },
    ...appMenus.map((group) => ({
      label: group.label,
      submenu: group.children.map(toNativeItem)
    }))
  ]

  return Menu.buildFromTemplate(template)
}

// 软件设置窗口单例：重复触发时聚焦已打开的窗口
let appSettingsWindow: BrowserWindow | null = null

/**
 * 打开软件设置窗口（单例）。
 * 设置窗口不参与关窗未保存检查：设置保存即落盘，无未保存状态。
 */
function openAppSettings(): void {
  if (appSettingsWindow && !appSettingsWindow.isDestroyed()) {
    appSettingsWindow.focus()
    return
  }

  const settingsWindow = new BrowserWindow({
    width: 720,
    height: 520,
    show: false,
    title: '软件设置',
    minimizable: false,
    maximizable: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })
  // 打标记供 before-quit / activate / window-all-closed 区分窗口类型
  ;(settingsWindow as BrowserWindow & { isAppSettingsWindow?: boolean }).isAppSettingsWindow = true
  appSettingsWindow = settingsWindow
  settingsWindow.on('closed', () => {
    appSettingsWindow = null
  })
  settingsWindow.on('ready-to-show', () => settingsWindow.show())

  if (process.env['ELECTRON_RENDERER_URL']) {
    settingsWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/settings.html`)
  } else {
    settingsWindow.loadFile(join(__dirname, '../renderer/settings.html'))
  }
}

function createWindow(): void {
  // 每次新建窗口都复位关窗保护状态：
  // macOS 上关闭窗口后应用仍在运行，重新打开窗口时必须重新启用未保存保护
  allowWindowClose = false
  quitRequested = false

  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  // 插件 iframe 只允许在 app-plugin:// 内导航，阻止脚本把页面导航到外部地址
  mainWindow.webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame) return
    if (!event.url.startsWith(`${PLUGIN_SCHEME}://`)) {
      event.preventDefault()
    }
  })

  if (!app.isPackaged) {
    mainWindow.webContents.openDevTools()
  }
  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
    // macOS 使用应用级原生菜单，窗口级菜单无效，这里只处理 Windows / Linux
    if (process.platform !== 'darwin') {
      mainWindow.setMenu(null)
    }
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // 关窗拦截：先通知渲染层检查未保存修改，由渲染层确认后再关闭
  // 在线更新安装时跳过拦截，避免未保存检查阻止重启安装
  mainWindow.on('close', (event) => {
    if (allowWindowClose || isInstallingUpdate()) return
    event.preventDefault()
    // 带上来源，渲染层据此区分“关闭窗口”和“退出应用”的按钮文案
    mainWindow.webContents.send('app:close-requested', 'window')
  })

  // 非 macOS：主窗口关闭后若只剩设置窗口，直接退出应用（设置窗口无独立菜单）
  mainWindow.on('closed', () => {
    if (process.platform !== 'darwin') {
      const rest = BrowserWindow.getAllWindows()
      if (
        rest.length > 0 &&
        rest.every(
          (w) => (w as BrowserWindow & { isAppSettingsWindow?: boolean }).isAppSettingsWindow === true
        )
      ) {
        rest.forEach((w) => w.destroy())
      }
    }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  // 注意：Electron 45 下 app.isPackaged 在开发模式也可能为 true，
  // 因此只用 electron-vite 注入的 ELECTRON_RENDERER_URL 判断是否为开发模式。
  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(async () => {
  // Set app user model id for windows
  // 与 electron-builder.yml 的 appId 保持一致，保证任务栏分组与通知身份正确
  electronApp.setAppUserModelId('com.yaaynn.bai-novel-editor')

  // macOS 开发态下 Dock 默认显示 Electron 占位图标，这里显式设置为应用图标
  // app.dock 仅在 macOS 上存在，其他平台为 undefined，使用可选链跳过
  app.dock?.setIcon(icon)

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // IPC test
  initialIpcMain()
  // 本地字体枚举需要 local-fonts 权限；剪贴板写入保持放行，避免复制功能被一刀切拒绝
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'local-fonts' || permission === 'clipboard-sanitized-write')
  })
  // 编辑器右键菜单：原生菜单 + 选中文本创建设定
  registerEditorContextMenuIpc()
  // 插件协议与 IPC：必须在 app ready 后注册
  registerPluginProtocol()
  registerPluginIpc()
  // AI 网络代理：在窗口创建前应用已保存的配置
  await initializeAIProxy()
  // 在线更新：注册 IPC，打包环境启动后静默检查一次
  initializeUpdater()

  // macOS 使用原生菜单栏，并与界面菜单共用同一份配置
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(buildApplicationMenu())
  }

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    // 设置窗口不算主窗口：只剩设置窗口时点 Dock 也要重建主窗口
    const windows = BrowserWindow.getAllWindows()
    if (
      windows.length === 0 ||
      windows.every((win) => (win as BrowserWindow & { isAppSettingsWindow?: boolean }).isAppSettingsWindow === true)
    ) {
      createWindow()
    }
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// 退出应用前同样先让渲染层处理未保存修改（Cmd+Q / 菜单退出）
app.on('before-quit', (event) => {
  // 在线更新安装时放行，否则重启安装会被未保存保护拦截
  if (allowWindowClose || isInstallingUpdate()) return

  const windows = BrowserWindow.getAllWindows()
  // 设置窗口无未保存状态：直接销毁，不参与确认广播，避免 Cmd+Q 卡死
  const settingsWindows = windows.filter(
    (win) => (win as BrowserWindow & { isAppSettingsWindow?: boolean }).isAppSettingsWindow === true
  )
  const mainWindowCount = windows.length - settingsWindows.length
  if (mainWindowCount === 0) return

  event.preventDefault()
  quitRequested = true
  settingsWindows.forEach((win) => win.destroy())
  windows
    .filter((win) => !win.isDestroyed())
    .forEach((win) => {
      win.webContents.send('app:close-requested', 'quit')
    })
})

// In this file you can include the rest of your app"s specific main process
// code. You can also put them in separate files and require them here.

// 系统文件和文件夹列表（会被过滤不显示）
const SYSTEM_FILES = new Set([
  // macOS
  '.DS_Store',
  '.Spotlight-V100',
  '.Trashes',
  '.fseventsd',
  '.TemporaryItems',
  '.VolumeIcon.icns',
  '.AppleDouble',
  '.LSOverride',
  '.com.apple.timemachine.donotpresent',
  '.AppleDB',
  '.AppleDesktop',
  // Windows
  'Thumbs.db',
  'desktop.ini',
  '$RECYCLE.BIN',
  'System Volume Information',
  '.ioby',
  // Linux
  '.Trash-1000',
  '.Trash',
  '.gvfs',
  'lost+found',
  // 其他常见
  '.git',
  '.svn',
  '.hg',
  '__pycache__',
  'node_modules',
  '.npm',
  '.yarn',
  // 设定库文件与写入临时文件（由设定库界面管理，不在文件树中显示）
  '.lore',
  '.lore.tmp',
  // 关系图文件与写入临时文件（由关系图界面管理，不在文件树中显示）
  '.relations.json',
  '.relations.json.tmp'
])

// 检查是否为系统文件
function isSystemFile(name: string): boolean {
  return SYSTEM_FILES.has(name)
}

// region 遍历目录
async function traverseDirectory(directoryPath: string): Promise<FileTreeDataNode | undefined> {
  try {
    // 获取当前目录的信息（异步 IO，避免阻塞主进程）
    const stats = await fs.promises.stat(directoryPath)
    let rootNode: FileTreeDataNode | undefined = undefined

    if (stats.isDirectory()) {
      rootNode = {
        title: path.basename(directoryPath),
        key: directoryPath,
        children: []
      }
    } else {
      throw new Error('Not a directory')
    }

    // 读取目录中的所有文件和目录
    const entries = await fs.promises.readdir(directoryPath, { withFileTypes: true })

    // 过滤系统文件
    const filteredEntries = entries.filter(entry => !isSystemFile(entry.name))

    // 检查是否为章节文件夹（包含 .chapter 文件）
    const hasChapterFile = filteredEntries.some(
      (entry) => !entry.isDirectory() && entry.name === '.chapter'
    )

    for (const entry of filteredEntries) {
      const fullPath = path.join(directoryPath, entry.name)

      // 跳过 .chapter 文件本身（只在树中显示文件夹）
      if (entry.name === '.chapter' && !entry.isDirectory()) {
        continue
      }

      // 跳过 .md 文件如果该目录是章节文件夹（章节内容不显示在树中）
      if (entry.name.endsWith('.md') && hasChapterFile) {
        continue
      }

      // .role 文件和其他文件都正常显示在树中

      // 检查是否为目录
      if (entry.isDirectory()) {
        // 递归调用自身以遍历子目录（递归内部已标记 isChapterFolder，无需重复读取）
        const childFileNodes = await traverseDirectory(fullPath)

        if (childFileNodes) {
          rootNode?.children?.push(childFileNodes)
        }
      } else {
        rootNode?.children?.push({
          title: entry.name,
          key: fullPath,
          isLeaf: true,
          children: []
        })
      }
    }

    // 如果是章节文件夹，添加 isChapterFolder 属性
    if (hasChapterFile) {
      rootNode.isChapterFolder = true
    }

    return rootNode
  } catch (error) {
    console.error(`Error reading directory: ${directoryPath}`, error)
  }
  return void 0
}
// endregion

// 当前工作区的目录监听器：全局只保留一个，切换工作区时关闭旧监听，避免监听器泄漏
let directoryWatcher: FSWatcher | null = null

const watchDir = (dirPath: string): FSWatcher => {
  // 关闭上一次的监听器
  if (directoryWatcher) {
    directoryWatcher.close()
  }

  const watcher = chokidar.watch(dirPath, {
    ignored: /(^|[/\\])\../, // 忽略 . 开头的文件和目录
    persistent: true
  })

  watcher
    .on('add', (path) => console.log(`File ${path} has been added`))
    .on('change', (path) => console.log(`File ${path} has been changed`))
    .on('unlink', (path) => console.log(`File ${path} has been removed`))
    .on('addDir', (path) => console.log(`Directory ${path} has been added`))
    .on('unlinkDir', (path) => console.log(`Directory ${path} has been removed`))

  directoryWatcher = watcher
  return watcher
}

function initialIpcMain(): void {
  ipcMain.on('ping', () => console.log('pong'))

  // 主题切换：让 macOS 原生标题栏、菜单等跟随应用明暗设置
  ipcMain.handle(channels.SET_NATIVE_THEME, (_event, theme: 'light' | 'dark'): void => {
    nativeTheme.themeSource = theme
  })

  // 软件设置：打开独立窗口、读取、保存并广播到所有窗口
  ipcMain.handle(channels.APP_SETTINGS_OPEN, (): void => {
    openAppSettings()
  })
  ipcMain.handle(channels.APP_SETTINGS_GET, async () => {
    return getAppSettings()
  })
  ipcMain.handle(channels.APP_SETTINGS_SAVE, async (_event, patch: AppSettings) => {
    const saved = await saveAppSettings(patch)
    // 广播到所有窗口（含设置窗口自身），主窗口监听后实时应用字体
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(channels.APP_SETTINGS_CHANGED, saved)
      }
    }
    return saved
  })

  // 打开目录选择对话框（带新建文件夹按钮）
  ipcMain.handle(
    channels.OPEN_DIRECTORY_DIALOG,
    async (): Promise<string | undefined> => {
      const result = await dialog.showOpenDialog({
        properties: ['openDirectory', 'createDirectory'],
        title: '选择工作区目录'
      })
      if (result.canceled || result.filePaths.length === 0) {
        return undefined
      }
      return result.filePaths[0]
    }
  )

  ipcMain.handle(
    channels.GET_DIRECTORY_TREE,
    async (_, directoryPath: string): Promise<FileTreeDataNode | undefined> => {
      return await traverseDirectory(directoryPath)
    }
  )
  ipcMain.handle(channels.SET_WATCH_DIRECTORY, async (_, directoryPath: string) => {
    watchDir(directoryPath)
  })

  // 工作区历史：主进程持久化，保证不同页面来源（dev / preview / 打包）共享同一份记录
  ipcMain.handle(channels.WORKSPACE_GET_STATE, async (): Promise<WorkspaceState> => {
    return getWorkspaceState()
  })
  ipcMain.handle(
    channels.WORKSPACE_REMEMBER,
    async (_, workspacePath: string): Promise<WorkspaceState> => {
      return rememberWorkspace(workspacePath)
    }
  )
  ipcMain.handle(
    channels.WORKSPACE_REMOVE,
    async (_, workspacePath: string): Promise<WorkspaceState> => {
      return removeWorkspace(workspacePath)
    }
  )
  ipcMain.handle(channels.WORKSPACE_CLEAR, async (): Promise<WorkspaceState> => {
    return clearWorkspaceHistory()
  })
  ipcMain.handle(
    channels.WORKSPACE_IMPORT,
    async (_, state: unknown): Promise<WorkspaceState> => {
      return importWorkspaceState(state)
    }
  )
  // 编辑器偏好：AI 行内提示开关与自定义提示词，存 userData 而非 localStorage
  ipcMain.handle(channels.EDITOR_SETTINGS_GET, async (): Promise<EditorSettings> => {
    return getEditorSettings()
  })
  ipcMain.handle(
    channels.EDITOR_SETTINGS_SAVE,
    async (_, patch: EditorSettings): Promise<EditorSettings> => {
      return saveEditorSettings(patch)
    }
  )
  ipcMain.handle(
    channels.SAVE_FILE,
    async (_, filePath: string, content: string): Promise<void> => {
      fs.writeFileSync(filePath, content)
    }
  )
  ipcMain.handle(channels.READ_FILE, async (_, filePath: string): Promise<string> => {
    return fs.readFileSync(filePath, 'utf8')
  })

  // 读取工作区共享的设定库文件；文件不存在时返回 null，由渲染层创建空设定库
  ipcMain.handle(
    channels.READ_LORE,
    async (_, workspacePath: string): Promise<LoreFile | null> => {
      const filePath = path.join(workspacePath, LORE_FILE_NAME)
      try {
        const content = await fs.promises.readFile(filePath, 'utf8')
        // 兼容带 BOM 的 JSON 文件
        return JSON.parse(content.replace(/^\uFEFF/, '')) as LoreFile
      } catch (error) {
        // 文件不存在属于正常情况；其他读取错误交给渲染层提示
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          console.error('读取设定库失败:', error)
        }
        return null
      }
    }
  )

  // 保存设定库：先写临时文件再重命名，避免写入中断导致 .lore 损坏
  ipcMain.handle(
    channels.SAVE_LORE,
    async (_, workspacePath: string, lore: LoreFile): Promise<void> => {
      const filePath = path.join(workspacePath, LORE_FILE_NAME)
      const tempPath = `${filePath}.tmp`
      await fs.promises.writeFile(tempPath, JSON.stringify(lore, null, 2), 'utf8')
      await fs.promises.rename(tempPath, filePath)
    }
  )

  // 关系图：读取小说目录下的 .relations.json
  ipcMain.handle(
    channels.READ_RELATIONS,
    async (_, novelPath: string): Promise<ReadRelationsResult> => {
      return await readRelationsFile(novelPath)
    }
  )

  // 关系图：原子保存（内部按小说路径串行写入）
  ipcMain.handle(
    channels.SAVE_RELATIONS,
    async (_, novelPath: string, data: RelationsFile): Promise<void> => {
      await saveRelationsFile(novelPath, data)
    }
  )

  // 关系图：把损坏文件重命名为备份，供界面“备份并重建”使用
  ipcMain.handle(
    channels.RECOVER_RELATIONS,
    async (_, novelPath: string): Promise<string | null> => {
      return await recoverRelationsFile(novelPath)
    }
  )

  // 关系图：把渲染层生成的 PNG data URL 通过保存对话框写到磁盘
  ipcMain.handle(
    channels.EXPORT_RELATIONS_IMAGE,
    async (event, payload: ExportRelationsImagePayload): Promise<ExportRelationsImageResult> => {
      const parentWindow = BrowserWindow.fromWebContents(event.sender) ?? undefined
      const options = {
        title: '导出关系图',
        defaultPath: payload.defaultFileName,
        filters: [{ name: 'PNG 图片', extensions: ['png'] }]
      }
      // 有父窗口时使用模态保存对话框，否则退回无父窗口版本
      const result = parentWindow
        ? await dialog.showSaveDialog(parentWindow, options)
        : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) {
        return { canceled: true }
      }

      try {
        // 只接受 PNG data URL，去掉前缀后按 Base64 写盘
        const base64 = payload.dataUrl.replace(/^data:image\/png;base64,/, '')
        if (!base64 || base64 === payload.dataUrl) {
          return { canceled: false, error: '图片数据格式不正确' }
        }
        await fs.promises.writeFile(result.filePath, Buffer.from(base64, 'base64'))
        return { canceled: false, filePath: result.filePath }
      } catch (error) {
        console.error('导出关系图失败:', error)
        return { canceled: false, error: (error as Error).message }
      }
    }
  )

  // AI 设定提取：设置读取 / 配置与提示词的增删改 / 模型调用
  ipcMain.handle(channels.LORE_AI_GET_SETTINGS, async () => {
    return await getLoreAISettings()
  })
  ipcMain.handle(
    channels.LORE_AI_SAVE_SETTINGS,
    async (_, mutation: LoreAISettingsMutation) => {
      return await updateLoreAISettings(mutation)
    }
  )
  ipcMain.handle(
    channels.LORE_AI_EXTRACT,
    async (_, request: LoreAIExtractRequest) => {
      return await extractLoreCandidates(request)
    }
  )

  // AI 补全单个设定：返回别名/简介/详情建议，由渲染层审核后写回
  ipcMain.handle(
    channels.LORE_AI_COMPLETE,
    async (_, request: LoreAICompleteRequest) => {
      return await completeLoreEntity(request)
    }
  )

  // AI 配置：扫描提供商提供的模型列表，供配置中勾选启用
  ipcMain.handle(
    channels.LORE_AI_LIST_MODELS,
    async (_, request: LoreAIModelListRequest) => {
      return await listAIModels(request)
    }
  )

  // AI 代理：测试尚未保存的代理配置，不影响正在进行的请求
  ipcMain.handle(
    channels.LORE_AI_PROXY_TEST,
    async (_, request: LoreAIProxyTestRequest) => {
      return await testLoreAIProxy(request)
    }
  )

  // AI 代理：读取系统代理并返回给界面，只填表单不保存
  ipcMain.handle(
    channels.LORE_AI_PROXY_RESOLVE,
    async (_, targetUrl?: string) => {
      return await resolveLoreAIProxyFromSystem(targetUrl)
    }
  )

  // AI 写作：开始流式生成，内容通过事件通道持续推送给渲染层
  ipcMain.handle(
    channels.AI_WRITING_STREAM,
    async (event, request: AIWritingStreamRequest) => {
      const sender = event.sender
      return await startAIWritingStream(request, (streamEvent) => {
        // 窗口关闭或刷新期间避免向已销毁的 webContents 发送
        if (!sender.isDestroyed()) {
          sender.send(channels.AI_WRITING_STREAM_EVENT, streamEvent)
        }
      })
    }
  )

  // AI 写作：用户停止生成时中断对应请求
  ipcMain.handle(channels.AI_WRITING_CANCEL, async (_, requestId: string) => {
    cancelAIWritingStream(requestId)
  })

  // AI 写作：动作类工具的用户确认结果，用于唤醒等待中的 Agent 循环
  ipcMain.handle(
    channels.AI_WRITING_TOOL_CONFIRM,
    async (_, request: AIWritingToolConfirmRequest) => {
      resolveAIWritingToolConfirm(request)
    }
  )

  // 读取设定头像：仅允许工作区内的图片，转换为 data URL 后交给渲染层
  ipcMain.handle(
    channels.READ_LORE_AVATAR,
    async (_, request: LoreAvatarRequest) => {
      return await readLoreAvatar(request)
    }
  )

  // 导出小说：弹保存对话框，按 Markdown / TXT / DOCX 生成并写盘
  ipcMain.handle(
    'export-novel',
    async (event, payload: ExportNovelPayload): Promise<ExportResult> => {
      // 以发起导出的窗口作为父窗口，保证保存对话框以模态方式显示
      const parentWindow = BrowserWindow.fromWebContents(event.sender) ?? undefined
      return await exportNovel(payload, parentWindow)
    }
  )

  // 窗口命令：供顶部“查看”菜单使用
  ipcMain.handle(
    'window-command',
    (event, command: 'reload' | 'toggle-fullscreen' | 'toggle-devtools'): void => {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (!win) return

      switch (command) {
        case 'reload':
          win.reload()
          break
        case 'toggle-fullscreen':
          win.setFullScreen(!win.isFullScreen())
          break
        case 'toggle-devtools':
          win.webContents.toggleDevTools()
          break
      }
    }
  )

  // 应用命令：退出与版本信息（供“文件/帮助”菜单使用）
  ipcMain.handle(
    'app-command',
    async (_, command: 'quit' | 'version'): Promise<string | undefined> => {
      if (command === 'version') {
        return app.getVersion()
      }
      if (command === 'quit') {
        app.quit()
      }
      return undefined
    }
  )

  // 渲染层确认可以关闭窗口（未保存内容已处理）
  ipcMain.handle('app:confirm-close', (event): void => {
    allowWindowClose = true
    if (quitRequested) {
      // 来自退出流程：关闭窗口后继续退出应用
      app.quit()
    } else {
      BrowserWindow.fromWebContents(event.sender)?.close()
    }
  })

  // 渲染层取消关闭（用户选择留在应用）
  ipcMain.handle('app:cancel-close', (): void => {
    quitRequested = false
  })

  // 创建目录
  ipcMain.handle(
    'create-directory',
    async (_, parentPath: string, dirName: string): Promise<string | undefined> => {
      try {
        const newDirPath = path.join(parentPath, dirName)
        if (!fs.existsSync(newDirPath)) {
          fs.mkdirSync(newDirPath, { recursive: true })
          return newDirPath
        }
        return undefined
      } catch (error) {
        console.error('Error creating directory:', error)
        return undefined
      }
    }
  )

  // 创建文件
  ipcMain.handle(
    'create-file',
    async (_, parentPath: string, fileName: string, content: string = ''): Promise<string | undefined> => {
      try {
        const newFilePath = path.join(parentPath, fileName)
        if (!fs.existsSync(newFilePath)) {
          fs.writeFileSync(newFilePath, content, 'utf8')
          return newFilePath
        }
        return undefined
      } catch (error) {
        console.error('Error creating file:', error)
        return undefined
      }
    }
  )

  // 删除文件或目录
  ipcMain.handle('delete-path', async (_, targetPath: string): Promise<boolean> => {
    try {
      const stats = fs.statSync(targetPath)
      if (stats.isDirectory()) {
        fs.rmSync(targetPath, { recursive: true })
      } else {
        fs.unlinkSync(targetPath)
      }
      return true
    } catch (error) {
      console.error('Error deleting path:', error)
      return false
    }
  })

  // 重命名文件或目录
  ipcMain.handle(
    'rename-path',
    async (_, oldPath: string, newName: string): Promise<string | undefined> => {
      try {
        const dir = path.dirname(oldPath)
        const newPath = path.join(dir, newName)
        if (!fs.existsSync(newPath)) {
          fs.renameSync(oldPath, newPath)
          return newPath
        }
        return undefined
      } catch (error) {
        console.error('Error renaming path:', error)
        return undefined
      }
    }
  )

  // 打开路径（使用系统文件管理器）
  ipcMain.handle('open-path', async (_, targetPath: string): Promise<void> => {
    shell.openPath(targetPath)
  })

  // 获取父目录路径
  ipcMain.handle('get-parent-path', async (_, filePath: string): Promise<string | undefined> => {
    try {
      return path.dirname(filePath)
    } catch {
      return undefined
    }
  })

  // 检查是否为章节文件夹（包含 .chapter 文件）
  ipcMain.handle(
    'check-chapter-folder',
    async (_, folderPath: string): Promise<{ isChapterFolder: boolean; chapterFilePath?: string }> => {
      try {
        const chapterFilePath = path.join(folderPath, '.chapter')
        if (fs.existsSync(chapterFilePath)) {
          return { isChapterFolder: true, chapterFilePath }
        }
        return { isChapterFolder: false }
      } catch {
        return { isChapterFolder: false }
      }
    }
  )

  // 读取章节文件夹下的所有章节文件
  ipcMain.handle(
    'get-chapter-files',
    async (_, folderPath: string): Promise<string[]> => {
      try {
        const entries = fs.readdirSync(folderPath, { withFileTypes: true })
        const chapterFiles = entries
          .filter(entry => !entry.isDirectory() && entry.name.endsWith('.md'))
          .map(entry => path.join(folderPath, entry.name))
          .sort()
        return chapterFiles
      } catch {
        return []
      }
    }
  )

  // 创建新的小说项目
  ipcMain.handle(
    'create-novel',
    async (_, parentPath: string, novelName: string): Promise<string | undefined> => {
      try {
        const novelPath = path.join(parentPath, novelName)
        if (fs.existsSync(novelPath)) {
          return undefined
        }
        // 创建文件夹
        fs.mkdirSync(novelPath, { recursive: true })
        // 创建 .chapter 文件
        const chapterFile = {
          name: novelName,
          description: '',
          author: '',
          chapterNumbering: {
            scope: 'novel',
            format: 'chinese-lower'
          },
          // 与渲染层 ChapterFile 结构保持一致：章节统一由卷（volumes）组织
          volumes: [
            {
              id: `vol_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
              title: '第一卷',
              chapters: []
            }
          ],
          // 保留旧版扁平字段，兼容仍在使用 chapters 的历史代码
          chapters: []
        }
        const chapterFilePath = path.join(novelPath, '.chapter')
        fs.writeFileSync(chapterFilePath, JSON.stringify(chapterFile, null, 2), 'utf8')
        return novelPath
      } catch (error) {
        console.error('Error creating novel:', error)
        return undefined
      }
    }
  )

  // 更新 .chapter 文件
  ipcMain.handle(
    'update-chapter-file',
    async (_, chapterFilePath: string, content: string): Promise<boolean> => {
      try {
        fs.writeFileSync(chapterFilePath, content, 'utf8')
        return true
      } catch (error) {
        console.error('Error updating chapter file:', error)
        return false
      }
    }
  )

  // 添加新章节
  ipcMain.handle(
    'add-chapter',
    async (_, novelPath: string, chapterTitle: string, insertIndex?: number): Promise<{ filePath: string; index: number } | undefined> => {
      try {
        const chapterFilePath = path.join(novelPath, '.chapter')
        const chapterContent = fs.readFileSync(chapterFilePath, 'utf8')
        const chapterData = JSON.parse(chapterContent)

        // 生成文件名
        const chapterNumber = (chapterData.chapters?.length || 0) + 1
        const fileName = `chapter-${String(chapterNumber).padStart(3, '0')}.md`
        const filePath = path.join(novelPath, fileName)

        // 如果文件已存在，添加后缀
        let finalPath = filePath
        let counter = 1
        while (fs.existsSync(finalPath)) {
          const name = `chapter-${String(chapterNumber).padStart(3, '0')}-${counter}`
          finalPath = path.join(novelPath, `${name}.md`)
          counter++
        }

        // 创建章节文件
        fs.writeFileSync(finalPath, `# ${chapterTitle}\n\n`, 'utf8')

        // 更新 .chapter 文件
        const chapterInfo = {
          id: `ch_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
          title: chapterTitle,
          file: path.basename(finalPath)
        }

        if (insertIndex !== undefined && insertIndex >= 0) {
          chapterData.chapters.splice(insertIndex, 0, chapterInfo)
        } else {
          chapterData.chapters.push(chapterInfo)
        }

        fs.writeFileSync(chapterFilePath, JSON.stringify(chapterData, null, 2), 'utf8')

        const index = insertIndex !== undefined ? insertIndex : (chapterData.chapters.length - 1)
        return { filePath: finalPath, index }
      } catch (error) {
        console.error('Error adding chapter:', error)
        return undefined
      }
    }
  )

  // 删除章节
  ipcMain.handle(
    'delete-chapter',
    async (_, novelPath: string, chapterFile: string): Promise<boolean> => {
      try {
        const chapterFilePath = path.join(novelPath, '.chapter')
        const chapterContent = fs.readFileSync(chapterFilePath, 'utf8')
        const chapterData = JSON.parse(chapterContent)

        // 删除文件
        const filePath = path.join(novelPath, chapterFile)
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath)
        }

        // 更新 .chapter 文件
        chapterData.chapters = chapterData.chapters.filter((ch: { file: string }) => ch.file !== chapterFile)
        fs.writeFileSync(chapterFilePath, JSON.stringify(chapterData, null, 2), 'utf8')

        return true
      } catch (error) {
        console.error('Error deleting chapter:', error)
        return false
      }
    }
  )

  // 读取多个章节文件
  ipcMain.handle(
    'read-chapters',
    async (_, chapterInfos: { file: string; novelPath: string }[]): Promise<{ file: string; content: string }[]> => {
      try {
        const results: { file: string; content: string }[] = []
        for (const { file, novelPath } of chapterInfos) {
          const filePath = path.join(novelPath, file)
          if (fs.existsSync(filePath)) {
            const content = fs.readFileSync(filePath, 'utf8')
            results.push({ file, content })
          }
        }
        return results
      } catch (error) {
        console.error('Error reading chapters:', error)
        return []
      }
    }
  )

  // 上传封面图片
  ipcMain.handle(
    'upload-cover',
    async (_, novelPath: string, fileName: string, fileData: { type: string; data: number[] }): Promise<string | false> => {
      try {
        const coversDir = path.join(novelPath, 'covers')
        if (!fs.existsSync(coversDir)) {
          fs.mkdirSync(coversDir, { recursive: true })
        }
        const filePath = path.join(coversDir, fileName)
        const buffer = Buffer.from(fileData.data)
        fs.writeFileSync(filePath, buffer)
        // 返回相对路径
        return `./covers/${fileName}`
      } catch (error) {
        console.error('Error uploading cover:', error)
        return false
      }
    }
  )

  // 读取图片文件并返回 base64
  ipcMain.handle(
    'read-image-base64',
    async (_, novelPath: string, relativePath: string): Promise<string | false> => {
      try {
        // 处理相对路径
        let fullPath: string
        if (relativePath.startsWith('./')) {
          fullPath = path.join(novelPath, relativePath.substring(2))
        } else {
          fullPath = path.join(novelPath, relativePath)
        }

        if (!fs.existsSync(fullPath)) {
          console.error('Image file not found:', fullPath)
          return false
        }

        const buffer = fs.readFileSync(fullPath)
        const ext = path.extname(fullPath).substring(1).toLowerCase()
        const mimeType = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`
        const base64 = buffer.toString('base64')
        return `data:${mimeType};base64,${base64}`
      } catch (error) {
        console.error('Error reading image:', error)
        return false
      }
    }
  )
}
