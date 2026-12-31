import { useCallback, useEffect, useMemo, useState, type JSX, type ReactNode } from 'react'
import { message } from '../components/notifications'
import type { PluginListResult } from '../../../utils/plugins'
import { useCore } from './CoreProvider'
import { PluginContext, type PluginContextValue } from './plugin-context'
import { PluginManager } from '../components/PluginManager'

/** 把未知异常转成可展示的文本 */
function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

/**
 * 插件 Provider：启动时扫描插件，响应菜单命令，并挂载插件管理器。
 * 放在应用最外层，保证工作区选择页也能打开插件管理。
 */
export function PluginProvider({ children }: { children: ReactNode }): JSX.Element {
  const { core } = useCore()
  const [state, setState] = useState<PluginListResult>({
    plugins: [],
    roots: [],
    defaultRoot: ''
  })
  const [loading, setLoading] = useState(false)
  const [managerOpen, setManagerOpen] = useState(false)

  /** 重新扫描插件 */
  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      const result = await window.api.listPlugins()
      setState(result)
    } catch (error) {
      message.error(getErrorMessage(error, '扫描插件失败'))
    } finally {
      setLoading(false)
    }
  }, [])

  // 首次挂载与菜单“重新扫描”都走同一个刷新逻辑
  useEffect(() => {
    void refresh()
    const handleOpenManager = (): void => setManagerOpen(true)
    const handleRefresh = (): void => {
      void refresh()
    }
    core.bus.on('plugins:manager:open', handleOpenManager)
    core.bus.on('plugins:refresh', handleRefresh)
    return () => {
      core.bus.off('plugins:manager:open', handleOpenManager)
      core.bus.off('plugins:refresh', handleRefresh)
    }
  }, [core, refresh])

  /** 启用/禁用插件 */
  const setEnabled = useCallback(
    async (pluginId: string, enabled: boolean): Promise<boolean> => {
      setLoading(true)
      try {
        const result = await window.api.setPluginEnabled(pluginId, enabled)
        setState(result)
        return true
      } catch (error) {
        message.error(getErrorMessage(error, '更新插件状态失败'))
        return false
      } finally {
        setLoading(false)
      }
    },
    []
  )

  /** 添加外部插件目录 */
  const addRoot = useCallback(async (): Promise<boolean> => {
    setLoading(true)
    try {
      const result = await window.api.addPluginRoot()
      if (!result) return false
      setState(result)
      message.success('已添加插件目录')
      return true
    } catch (error) {
      message.error(getErrorMessage(error, '添加插件目录失败'))
      return false
    } finally {
      setLoading(false)
    }
  }, [])

  /** 移除外部插件目录 */
  const removeRoot = useCallback(async (directory: string): Promise<void> => {
    setLoading(true)
    try {
      const result = await window.api.removePluginRoot(directory)
      setState(result)
      message.success('已移除插件目录')
    } catch (error) {
      message.error(getErrorMessage(error, '移除插件目录失败'))
    } finally {
      setLoading(false)
    }
  }, [])

  /** 打开插件目录 */
  const openDirectory = useCallback(async (directory?: string): Promise<void> => {
    try {
      await window.api.openPluginDirectory(directory)
    } catch (error) {
      message.error(getErrorMessage(error, '无法打开插件目录'))
    }
  }, [])

  /** 打开插件管理器 */
  const openManager = useCallback((): void => setManagerOpen(true), [])

  const enabledPlugins = useMemo(
    () => state.plugins.filter((plugin) => plugin.enabled && !plugin.error),
    [state.plugins]
  )

  const value = useMemo<PluginContextValue>(
    () => ({
      plugins: state.plugins,
      enabledPlugins,
      roots: state.roots,
      defaultRoot: state.defaultRoot,
      loading,
      refresh,
      setEnabled,
      addRoot,
      removeRoot,
      openDirectory,
      openManager
    }),
    [
      state.plugins,
      state.roots,
      state.defaultRoot,
      enabledPlugins,
      loading,
      refresh,
      setEnabled,
      addRoot,
      removeRoot,
      openDirectory,
      openManager
    ]
  )

  return (
    <PluginContext.Provider value={value}>
      {children}
      <PluginManager open={managerOpen} onClose={() => setManagerOpen(false)} />
    </PluginContext.Provider>
  )
}
