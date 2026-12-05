import { createContext, useContext } from 'react'
import type { PluginDescriptor } from '../../../utils/plugins'

/** 插件上下文：列表、目录与操作 */
export interface PluginContextValue {
  /** 全部插件，包含无效插件 */
  plugins: PluginDescriptor[]
  /** 可打开的插件 */
  enabledPlugins: PluginDescriptor[]
  /** 默认目录 + 外部目录 */
  roots: string[]
  /** 默认插件目录 */
  defaultRoot: string
  /** 是否正在扫描或操作 */
  loading: boolean
  /** 重新扫描 */
  refresh: () => Promise<void>
  /** 启用/禁用插件 */
  setEnabled: (pluginId: string, enabled: boolean) => Promise<boolean>
  /** 选择并添加外部目录；取消返回 false */
  addRoot: () => Promise<boolean>
  /** 移除外部目录（不删除磁盘文件） */
  removeRoot: (directory: string) => Promise<void>
  /** 在系统文件管理器中打开目录 */
  openDirectory: (directory?: string) => Promise<void>
  /** 打开插件管理弹窗 */
  openManager: () => void
}

/** 插件上下文对象：Provider 与消费方共享 */
export const PluginContext = createContext<PluginContextValue | null>(null)

/** 读取插件上下文 */
export function usePlugins(): PluginContextValue {
  const context = useContext(PluginContext)
  if (!context) {
    throw new Error('usePlugins 必须在 PluginProvider 内使用')
  }
  return context
}
