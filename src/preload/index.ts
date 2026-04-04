import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { TreeDataNode } from 'antd'
import { channels } from '../utils/channels'

export interface IElectronWindowAPI {
  getDirectoryTree: (directoryPath: string) => Promise<TreeDataNode | undefined>
  saveFile: (filePath: string, content: string) => Promise<void>
  readFile: (filePath: string) => Promise<string>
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
