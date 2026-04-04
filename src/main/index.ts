import { app, shell, BrowserWindow, ipcMain, dialog } from 'electron'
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
      const fullPath = path.join(directoryPath, entry.name)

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
}
