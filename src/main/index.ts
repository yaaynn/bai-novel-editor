import { app, shell, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { channels } from '../utils/channels'
import * as fs from 'node:fs'
import { TreeDataNode } from 'antd'
import * as path from 'node:path'
import chokidar from 'chokidar'

function createWindow(): void {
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

  if (!app.isPackaged) {
    mainWindow.webContents.openDevTools()
  }
  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
    mainWindow.setMenu(null)
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.electron')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // IPC test
  initialIpcMain()

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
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

// In this file you can include the rest of your app"s specific main process
// code. You can also put them in separate files and require them here.

// region 遍历目录
async function traverseDirectory(directoryPath): Promise<TreeDataNode | undefined> {
  try {
    // 获取当前目录的信息
    const stats = fs.statSync(directoryPath)
    let rootNode: TreeDataNode | undefined = undefined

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
    const entries = fs.readdirSync(directoryPath, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(entry.parentPath, entry.name)

      // 检查是否为目录
      if (entry.isDirectory()) {
        // 递归调用自身以遍历子目录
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
    return rootNode
  } catch (error) {
    console.error(`Error reading directory: ${directoryPath}`, error)
  }
  return void 0
}
// endregion

const watchDir = (dirPath): chokidar.FSWatcher => {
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

  return watcher
}

watchDir('./my-directory')

function initialIpcMain(): void {
  ipcMain.on('ping', () => console.log('pong'))

  ipcMain.handle(
    channels.GET_DIRECTORY_TREE,
    async (_, directoryPath: string): Promise<TreeDataNode | undefined> => {
      return await traverseDirectory(directoryPath)
    }
  )
  ipcMain.handle(channels.SET_WATCH_DIRECTORY, async (_, directoryPath: string) => {
    watchDir(directoryPath)
  })
  ipcMain.handle(
    channels.SAVE_FILE,
    async (_, filePath: string, content: string): Promise<void> => {
      fs.writeFileSync(filePath, content)
    }
  )
  ipcMain.handle(channels.READ_FILE, async (_, filePath: string): Promise<string> => {
    return fs.readFileSync(filePath, 'utf8')
  })
}
