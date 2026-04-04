import { ElectronAPI } from '@electron-toolkit/preload'
import { IElectronWindowAPI } from "./index";

declare global {
  interface Window {
    electron: ElectronAPI
    api: IElectronWindowAPI
  }
}
