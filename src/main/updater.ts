/**
 * 主进程在线更新（electron-updater）。
 *
 * 设计要点：
 * - 仅打包后的正式环境启用；electron-vite dev / preview 没有 app-update.yml，直接禁用。
 * - autoDownload=false：发现新版本后由用户确认，避免启动时偷偷占用带宽。
 * - macOS 走发布页手动下载（应用未使用 Developer ID 正式签名，无法可靠自动安装）；
 *   Windows / Linux 使用 electron-updater 自动下载并重启安装。
 */
import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { ProgressInfo, UpdateInfo } from 'electron-updater'
import { channels } from '../utils/channels'
import { RELEASES_URL, type UpdateStatus } from '../utils/updater'

/** 开发服务器地址由 electron-vite 注入，存在即代表运行在开发模式 */
const isDevServer = Boolean(process.env['ELECTRON_RENDERER_URL'])

/**
 * 是否允许自动下载安装：
 * - macOS 未使用 Developer ID 正式签名，改为打开发布页手动下载
 * - Linux 只有 AppImage 安装形态支持自动更新，deb 安装同样走发布页
 */
const CAN_AUTO_UPDATE =
  process.platform !== 'darwin' &&
  (process.platform !== 'linux' || Boolean(process.env['APPIMAGE']))

/** 启动后延迟检查更新的时间（毫秒），避开窗口初始化与首屏渲染 */
const STARTUP_CHECK_DELAY = 8000

/** 是否已完成初始化，避免重复注册 IPC 与事件 */
let initialized = false

/** 最近一次更新状态；渲染层挂载或刷新后可主动读取 */
let currentStatus: UpdateStatus = { state: 'idle', canAutoUpdate: CAN_AUTO_UPDATE }

/** 本次检查是否由用户手动触发，决定是否展示“已是最新 / 检查失败”等提示 */
let manualCheck = false

/** 正在进行的检查 Promise，避免重复触发并发检查 */
let checkPromise: Promise<void> | undefined

/** 是否正在执行“退出并安装”，用于绕过主进程的未保存关窗保护 */
let installing = false

/** 启动静默检查定时器 */
let startupTimer: NodeJS.Timeout | undefined

/** 启动阶段的静默检查是否已经安排 */
function broadcast(status: UpdateStatus): void {
  currentStatus = status
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(channels.UPDATE_STATUS, status)
  }
}

/** 读取并清除手动检查标记 */
function consumeManual(): boolean {
  const manual = manualCheck
  manualCheck = false
  return manual
}

/** 统一构造错误状态，供事件回调与异常兜底复用 */
function buildErrorStatus(error: unknown, manual: boolean): UpdateStatus {
  const message = error instanceof Error ? error.message : String(error)
  return { state: 'error', message, manual, canAutoUpdate: CAN_AUTO_UPDATE }
}

/** 绑定 electron-updater 的事件，转换为渲染层可消费的状态 */
function bindUpdaterEvents(): void {
  autoUpdater.autoDownload = false
  // 下载完成后若用户没有立即重启，退出应用时自动安装
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => {
    broadcast({ state: 'checking', manual: manualCheck, canAutoUpdate: CAN_AUTO_UPDATE })
  })

  autoUpdater.on('update-available', (info: UpdateInfo) => {
    broadcast({
      state: 'available',
      version: info.version,
      manual: consumeManual(),
      canAutoUpdate: CAN_AUTO_UPDATE
    })
  })

  autoUpdater.on('update-not-available', () => {
    broadcast({ state: 'not-available', manual: consumeManual(), canAutoUpdate: CAN_AUTO_UPDATE })
  })

  autoUpdater.on('download-progress', (progress: ProgressInfo) => {
    broadcast({
      state: 'downloading',
      percent: Math.round(progress.percent),
      canAutoUpdate: CAN_AUTO_UPDATE
    })
  })

  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    broadcast({
      state: 'downloaded',
      version: info.version,
      canAutoUpdate: CAN_AUTO_UPDATE
    })
  })

  autoUpdater.on('error', (error: Error) => {
    broadcast(buildErrorStatus(error, consumeManual()))
  })
}

/** 执行一次更新检查；manual 决定结果是否以弹窗形式提醒用户 */
function requestCheck(manual: boolean): Promise<void> {
  // 环境不支持时直接返回禁用状态，让渲染层给出手动下载入口
  if (currentStatus.state === 'disabled') {
    broadcast({
      state: 'disabled',
      manual,
      canAutoUpdate: CAN_AUTO_UPDATE,
      message: '当前运行环境不支持在线更新'
    })
    return Promise.resolve()
  }

  // 已有检查在途：复用同一个 Promise，并把提示升级为手动
  if (checkPromise) {
    if (manual) manualCheck = true
    return checkPromise
  }

  manualCheck = manual
  checkPromise = (async (): Promise<void> => {
    try {
      await autoUpdater.checkForUpdates()
    } catch (error) {
      // electron-updater 通常已触发 error 事件；这里只兜底未触发事件的情况
      if (currentStatus.state !== 'error') {
        broadcast(buildErrorStatus(error, consumeManual()))
      }
    } finally {
      checkPromise = undefined
    }
  })()

  return checkPromise
}

/** 注册渲染层可调用的更新 IPC */
function registerIpcHandlers(): void {
  // 读取当前状态：页面刷新后据此恢复“已下载待安装”等提示
  ipcMain.handle(channels.UPDATE_GET_STATUS, (): UpdateStatus => currentStatus)

  // 手动检查更新
  ipcMain.handle(channels.UPDATE_CHECK, (): Promise<void> => requestCheck(true))

  // 下载更新；macOS 直接打开发布页
  ipcMain.handle(channels.UPDATE_DOWNLOAD, async (): Promise<void> => {
    if (!CAN_AUTO_UPDATE) {
      await shell.openExternal(RELEASES_URL)
      return
    }
    if (currentStatus.state !== 'available') return

    try {
      await autoUpdater.downloadUpdate()
    } catch (error) {
      broadcast(buildErrorStatus(error, true))
    }
  })

  // 退出并安装已下载的更新
  ipcMain.handle(channels.UPDATE_INSTALL, (): void => {
    if (!CAN_AUTO_UPDATE) return
    // 标记安装中，让关窗 / 退出保护放行
    installing = true
    autoUpdater.quitAndInstall(true, true)
  })

  // 打开发布页（手动下载入口）
  ipcMain.handle(channels.UPDATE_OPEN_RELEASES, async (): Promise<void> => {
    await shell.openExternal(RELEASES_URL)
  })
}

/**
 * 应用启动时调用：注册 IPC，并在正式环境安排一次静默检查。
 * 必须在 app ready 之后调用（依赖 BrowserWindow 与 app.isPackaged）。
 */
export function initializeUpdater(): void {
  if (initialized) return
  initialized = true

  registerIpcHandlers()

  // 开发 / 预览模式没有更新元数据与已安装包，禁用自动更新
  if (isDevServer || !app.isPackaged) {
    currentStatus = {
      state: 'disabled',
      canAutoUpdate: CAN_AUTO_UPDATE,
      message: '当前运行环境不支持在线更新（开发模式）'
    }
    return
  }

  bindUpdaterEvents()

  // 启动静默检查：只提示发现新版本，不提示“已是最新”
  startupTimer = setTimeout(() => {
    void requestCheck(false)
  }, STARTUP_CHECK_DELAY)
  // 定时器不应阻止应用退出
  startupTimer.unref?.()
}

/** 是否正在退出并安装更新：主进程据此放行窗口关闭与 before-quit */
export function isInstallingUpdate(): boolean {
  return installing
}
