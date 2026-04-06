import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { TreeDataNode } from 'antd'
import { channels } from '../utils/channels'

export interface IElectronWindowAPI {
  getDirectoryTree: (directoryPath: string) => Promise<TreeDataNode | undefined>
  saveFile: (filePath: string, content: string) => Promise<void>
  readFile: (filePath: string) => Promise<string>
  openDirectoryDialog: () => Promise<string | undefined>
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
}
// Custom APIs for renderer
const api: IElectronWindowAPI = {
  getDirectoryTree: (directoryPath: string): Promise<TreeDataNode | undefined> => {
    return ipcRenderer.invoke(channels.GET_DIRECTORY_TREE, directoryPath)
  },
  // 保存文件
  saveFile: (filePath: string, content: string): Promise<void> => {
    return ipcRenderer.invoke(channels.SAVE_FILE, filePath, content)
  },
  readFile: (filePath: string): Promise<string> => {
    return ipcRenderer.invoke(channels.READ_FILE, filePath)
  },
  // 打开目录选择对话框
  openDirectoryDialog: (): Promise<string | undefined> => {
    return ipcRenderer.invoke(channels.OPEN_DIRECTORY_DIALOG)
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
