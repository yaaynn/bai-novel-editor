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
