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
  '.yarn'
])

// 检查是否为系统文件
function isSystemFile(name: string): boolean {
  return SYSTEM_FILES.has(name)
}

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
        // 递归调用自身以遍历子目录
        const childFileNodes = await traverseDirectory(fullPath)

        if (childFileNodes) {
          // 标记章节文件夹
          const entryEntries = fs.readdirSync(fullPath, { withFileTypes: true })
          const isChapterFolder = entryEntries.some(
            (e) => !e.isDirectory() && e.name === '.chapter'
          )
          if (isChapterFolder) {
            childFileNodes.isChapterFolder = true
          }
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
