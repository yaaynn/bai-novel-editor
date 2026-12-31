import { JSX, useEffect, useState, useCallback } from 'react'
import { TopMenu } from './components/TopMenu'
import { menus } from './configs/menus'
import { ModalDialog } from './components/ModalDialog'
import { message } from './components/notifications'
import { Explorer } from './components/Explorer'
import { MainEditWindow } from './components/MainEditWindow'
import { NovelSettings } from './components/NovelSettings'
import { Allotment } from 'allotment'
import { BottomToolbarComponent } from './components/BottomToolbarComponent'
import { WorkspaceSelector } from './components/WorkspaceSelector'
import { WorkspaceHistoryList } from './components/WorkspaceHistoryList'
import { LocalStorageKeys } from './utils/LocalStorageKeys'
import { readWorkspaceHistory } from './utils/workspaceHistory'
import type { WorkspaceHistoryItem } from '../../utils/workspace'
import { applyAppSettings } from '../../utils/app-settings'
import { useCore } from './providers/CoreProvider'
import { LoreProvider } from './providers/LoreProvider'
import type { FileTreeDataNode } from '../../utils/file-tree'
import { AppMenuKeys } from '../../utils/app-menus'

function App(): JSX.Element {
  const { core } = useCore()
  // 工作区路径
  const [workspacePath, setWorkspacePath] = useState<string | undefined>(undefined)
  // 文件树数据
  const [treeDataNode, setTreeDataNode] = useState<FileTreeDataNode | undefined>(undefined)
  // 是否正在加载
  const [isLoading, setIsLoading] = useState<boolean>(false)
  // 是否正在初始化工作区（启动时检查上次工作区，避免闪现选择页）
  const [isInitializing, setIsInitializing] = useState<boolean>(true)
  // 工作区历史（最近打开）
  const [workspaceHistory, setWorkspaceHistory] = useState<WorkspaceHistoryItem[]>([])
  // “最近工作区”弹窗
  const [showWorkspaceHistory, setShowWorkspaceHistory] = useState<boolean>(false)
  const [infoDialog, setInfoDialog] = useState<{ title: string; content: JSX.Element } | null>(null)
  // 是否显示底部工具栏
  const [openBottomToolbarWindow, setOpenBottomToolbarWindow] = useState<boolean>(false)
  // 资源管理器是否可见：收起/拖到 0 后持久化用户偏好
  const [explorerVisible, setExplorerVisible] = useState<boolean>(
    () => localStorage.getItem(LocalStorageKeys.EXPLORER_VISIBLE) !== 'false'
  )

  const handleExplorerVisibleChange = useCallback((visible: boolean): void => {
    setExplorerVisible(visible)
    localStorage.setItem(LocalStorageKeys.EXPLORER_VISIBLE, String(visible))
  }, [])
  // 小说设置弹窗状态
  const [novelSettings, setNovelSettings] = useState<{
    visible: boolean
    folderPath: string
    chapterFilePath: string
  }>({
    visible: false,
    folderPath: '',
    chapterFilePath: ''
  })

  // 更新底部工具栏显示状态
  function handleUpdateBottomToolbarWindow(windowCount: number): void {
    setOpenBottomToolbarWindow(windowCount > 0)
  }

  // 只加载目录树并切换当前工作区，不写历史（用于刷新文件树）
  const loadWorkspaceTree = useCallback(async (path: string): Promise<boolean> => {
    setIsLoading(true)
    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const treeData = await window.api.getDirectoryTree(path)
      // 主进程读取失败（目录不存在/无权限）时返回 undefined
      if (!treeData) return false
      setTreeDataNode(treeData)
      setWorkspacePath(path)
      return true
    } catch {
      return false
    } finally {
      setIsLoading(false)
    }
  }, [])

  // 统一打开工作区入口：校验目录、更新当前工作区并写入主进程记录
  const openWorkspace = useCallback(
    async (path: string): Promise<boolean> => {
      const success = await loadWorkspaceTree(path)
      if (!success) {
        // 路径失效：尝试从历史中移除（主进程会同时清掉“上次工作区”）
        try {
          const state = await window.api.removeWorkspace(path)
          setWorkspaceHistory(state.history)
        } catch {
          // 历史文件不可写时仅提示，不让异常中断后续流程
        }
        message.error('工作区不存在或无法访问，已从历史中移除')
        return false
      }

      // 记录成功打开：写入上次路径并置顶历史；持久化失败不影响本次打开
      try {
        const state = await window.api.rememberWorkspace(path)
        setWorkspaceHistory(state.history)
      } catch {
        message.warning('工作区已打开，但最近打开记录保存失败')
      }
      return true
    },
    [loadWorkspaceTree]
  )

  // 从历史中移除工作区（不删除磁盘文件）
  const handleRemoveWorkspaceHistory = useCallback((path: string): void => {
    void window.api
      .removeWorkspace(path)
      .then((state) => setWorkspaceHistory(state.history))
      .catch(() => message.error('无法更新最近工作区，请检查应用数据目录权限'))
  }, [])

  // 清空工作区历史
  const handleClearWorkspaceHistory = useCallback((): void => {
    void window.api
      .clearWorkspaceHistory()
      .then((state) => setWorkspaceHistory(state.history))
      .catch(() => message.error('无法清空最近工作区，请检查应用数据目录权限'))
  }, [])

  // 刷新文件树
  const refreshFileTree = useCallback((): void => {
    if (workspacePath) {
      void loadWorkspaceTree(workspacePath)
    }
  }, [workspacePath, loadWorkspaceTree])

  // 顶部菜单命令分发
  const handleMenuClick = useCallback(
    async (key: string): Promise<void> => {
      switch (key) {
        case 'file:open-workspace': {
          // 选择并切换到新的工作区
          const selected = await window.api.openDirectoryDialog()
          if (!selected) return
          await openWorkspace(selected)
          break
        }
        case 'file:recent-workspaces':
          // 打开“最近工作区”弹窗
          setShowWorkspaceHistory(true)
          break
        case 'file:close-workspace':
          if (!workspacePath) {
            message.info('当前没有打开的工作区')
            break
          }
          // 交给主编辑区检查未保存修改并清空标签页，完成后通知外层回到选择页
          core.bus.emit('menu:close-workspace')
          break
        case 'file:new-novel':
          // 交给资源管理器弹出新建小说对话框
          core.bus.emit('menu:new-novel')
          break
        case 'file:close-tab':
          core.bus.emit('menu:close-tab')
          break
        case 'file:export-md':
          core.bus.emit('menu:export', 'md')
          break
        case 'file:export-txt':
          core.bus.emit('menu:export', 'txt')
          break
        case 'file:export-docx':
          core.bus.emit('menu:export', 'docx')
          break
        case 'file:export-picker':
          // 打开格式选择弹窗（与 Ctrl/Cmd+Shift+E 快捷键一致）
          core.bus.emit('menu:export-picker')
          break
        case 'file:quit':
          await window.api.appCommand('quit')
          break
        case 'edit:save':
          // 由主编辑区保存当前小说章节
          core.bus.emit('menu:save')
          break
        case AppMenuKeys.quickPlot:
          // 由当前小说编辑界面弹出 Cmd+I 快速剧情浮层
          core.bus.emit('menu:quick-plot')
          break
        case AppMenuKeys.appSettings:
          // 打开独立软件设置窗口
          void window.api.openAppSettings()
          break
        case 'view:reload':
          if (!workspacePath) {
            // 未加载工作区时没有可丢失的编辑内容，直接刷新
            await window.api.windowCommand('reload')
            break
          }
          // 交给主编辑区检查未保存修改后再刷新
          core.bus.emit('menu:reload')
          break
        case 'view:fullscreen':
          await window.api.windowCommand('toggle-fullscreen')
          break
        case 'view:devtools':
          await window.api.windowCommand('toggle-devtools')
          break
        case 'create-name-tool':
          // 工具窗口统一由底部工具栏响应
          core.bus.emit('top-toolbar:window:open', { key, name: '起名工具' })
          break
        case 'say-tool':
          core.bus.emit('top-toolbar:window:open', { key, name: '说话工具' })
          break
        case 'random-tool':
          core.bus.emit('top-toolbar:window:open', { key, name: '随机工具' })
          break
        case 'system-panel-tool':
          core.bus.emit('top-toolbar:window:open', { key, name: '系统面板工具' })
          break
        case 'plugins:manager':
          // 由插件 Provider 打开管理弹窗
          core.bus.emit('plugins:manager:open')
          break
        case 'plugins:open-directory':
          // 打开默认插件目录，便于放入本地插件
          void window.api.openPluginDirectory().catch((error: unknown) => {
            message.error(error instanceof Error ? error.message : '无法打开插件目录')
          })
          break
        case 'plugins:refresh':
          // 通知插件 Provider 重新扫描
          core.bus.emit('plugins:refresh')
          break
        case 'lore:library':
          // 打开设定库（不限定类型）
          core.bus.emit('lore:open', {})
          break
        case 'lore:relations':
          // 打开当前小说的关系图；由主编辑区决定目标小说
          core.bus.emit('relations:open-active')
          break
        case 'lore:character':
          core.bus.emit('lore:open', { type: 'character' })
          break
        case 'lore:scene':
          core.bus.emit('lore:open', { type: 'scene' })
          break
        case 'lore:equipment':
          core.bus.emit('lore:open', { type: 'equipment' })
          break
        case 'lore:skill':
          core.bus.emit('lore:open', { type: 'skill' })
          break
        case 'lore:faction':
          core.bus.emit('lore:open', { type: 'faction' })
          break
        case 'help:shortcuts':
          setInfoDialog({
            title: '快捷键说明',
            content: (
              <div className="text-sm leading-7">
                <div>Ctrl / Cmd + S：保存当前章节</div>
                <div>Ctrl / Cmd + I：快速写剧情</div>
                <div>Ctrl / Cmd + ,：软件设置</div>
                <div>Ctrl / Cmd + Shift + E：导出整本小说</div>
                <div>Ctrl / Cmd + W：关闭当前标签页</div>
                <div>Ctrl / Cmd + N：新建小说</div>
                <div>Ctrl / Cmd + O：打开工作区</div>
                <div>Ctrl / Cmd + R：重新加载（有未保存修改会先提示）</div>
                <div>切换章节：有未保存修改时会提示保存</div>
                <div>自动保存：默认开启，停止输入 3 秒后保存</div>
              </div>
            )
          })
          break
        case 'help:check-update':
          // 结果提示与下载进度由 UpdateNotifier 统一根据主进程状态展示
          await window.api.checkForUpdates()
          break
        case 'help:about': {
          const version = await window.api.appCommand('version')
          const versions = window.electron?.process?.versions
          setInfoDialog({
            title: '关于 小说编辑器',
            content: (
              <div className="text-sm leading-7">
                <div>应用版本：{version ?? '未知'}</div>
                <div>Electron：{versions?.electron ?? '未知'}</div>
                <div>Chromium：{versions?.chrome ?? '未知'}</div>
                <div>Node.js：{versions?.node ?? '未知'}</div>
              </div>
            )
          })
          break
        }
        default:
          break
      }
    },
    [core, openWorkspace, workspacePath]
  )

  // macOS 原生菜单命令：复用界面菜单的同一套分发逻辑
  useEffect(() => {
    const unsubscribe = window.api.onMenuCommand((key) => {
      void handleMenuClick(key)
    })
    return unsubscribe
  }, [handleMenuClick])

  // 软件设置：启动时应用已保存字体，并跟随设置窗口的实时变更
  useEffect(() => {
    void window.api.getAppSettings().then((settings) => {
      applyAppSettings(settings, document.documentElement.style)
    })
    const unsubscribe = window.api.onAppSettingsChanged((settings) => {
      applyAppSettings(settings, document.documentElement.style)
    })
    return unsubscribe
  }, [])

  // 主编辑区确认关闭工作区后，回到工作区选择页
  useEffect(() => {
    const handleWorkspaceClose = (): void => {
      setWorkspacePath(undefined)
      setTreeDataNode(undefined)
    }
    core.bus.on('workspace:close', handleWorkspaceClose)
    return () => core.bus.off('workspace:close', handleWorkspaceClose)
  }, [core])

  // 工作区选中回调：统一走 openWorkspace（负责校验并写入历史）
  const handleWorkspaceSelected = (path: string): void => {
    void openWorkspace(path)
  }

  // 初始化：从主进程读取上次工作区与历史，没有则停留在选择页
  useEffect(() => {
    const initializeWorkspace = async (): Promise<void> => {
      try {
        // 旧版本把记录存在 localStorage：首次升级时导入，之后统一由主进程持久化
        const legacyPath = localStorage.getItem(LocalStorageKeys.WORKSPACE_PATH) ?? ''
        const state = await window.api.importWorkspaceState({
          lastWorkspacePath: legacyPath,
          history: readWorkspaceHistory()
        })
        setWorkspaceHistory(state.history)

        const candidate = state.lastWorkspacePath || state.history[0]?.path
        if (candidate) {
          // 路径失效时 openWorkspace 会提示并清理记录，随后停留在选择页
          await openWorkspace(candidate)
        }
      } catch (error) {
        // 历史文件不可读/不可写等异常：忽略历史记录，回退到工作区选择页
        console.error('初始化工作区失败:', error)
        setWorkspaceHistory([])
        message.warning('读取最近工作区失败，请手动选择工作区')
      } finally {
        // 无论成功失败都退出加载态，避免永久卡在“正在打开上次的工作区”
        setIsInitializing(false)
      }
    }

    void initializeWorkspace()
    // 仅首次挂载执行一次
  }, [])

  // 启动时检查上次工作区，显示加载态避免闪一下选择页
  if (isInitializing) {
    return (
      <div
        data-testid="app-loading"
        className="h-screen w-screen flex flex-col items-center justify-center gap-3 bg-base-200"
      >
        <span className="loading loading-spinner loading-lg text-primary" />
        <div className="text-sm text-base-content/60">正在打开上次的工作区…</div>
      </div>
    )
  }

  // 未选择工作区时显示选择器
  if (!workspacePath) {
    return (
      <WorkspaceSelector
        history={workspaceHistory}
        onWorkspaceSelected={handleWorkspaceSelected}
        onOpenHistory={(path) => void openWorkspace(path)}
        onRemoveHistory={handleRemoveWorkspaceHistory}
        onClearHistory={handleClearWorkspaceHistory}
        isLoading={isLoading}
      />
    )
  }

  // macOS 使用系统原生菜单栏，隐藏界面内菜单，避免出现两套菜单
  const useNativeMenu = window.electron?.process?.platform === 'darwin'

  return (
    <LoreProvider workspacePath={workspacePath}>
      <div
        data-testid="app-shell"
        className="h-screen w-screen relative flex flex-col overflow-hidden bg-base-100 text-base-content"
      >
        {!useNativeMenu && (
          <div className={'w-full'}>
            <TopMenu menuItems={menus} onMenuClick={handleMenuClick} />
          </div>
        )}
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          <Allotment
            minSize={100}
            onVisibleChange={(index, visible) => {
              // 索引 0 为资源管理器；拖到 0 时 Allotment 触发隐藏
              if (index === 0) handleExplorerVisibleChange(visible)
            }}
          >
            {/*顶部菜单*/}
            <Allotment.Pane
              visible={explorerVisible}
              preferredSize={240}
              minSize={120}
              snap
              className={'h-full'}
            >
              <Explorer
                fileTreeDataNode={treeDataNode ? [treeDataNode] : []}
                workspacePath={workspacePath}
                onRefresh={refreshFileTree}
                onCollapse={() => handleExplorerVisibleChange(false)}
                onChangeWorkspace={() => {
                  // 回到工作区选择页；历史记录与“上次工作区”保留
                  setWorkspacePath(undefined)
                  setTreeDataNode(undefined)
                }}
                onNovelSettings={(folderPath, chapterFilePath) => {
                  setNovelSettings({
                    visible: true,
                    folderPath,
                    chapterFilePath
                  })
                }}
              />
            </Allotment.Pane>
            {/*主区域*/}
            <Allotment vertical={true}>
              {/*编辑区和右工具区域*/}
              <Allotment.Pane>
                <Allotment vertical={false}>
                  {/*编辑区*/}
                  <Allotment.Pane>
                    <MainEditWindow
                      explorerVisible={explorerVisible}
                      onShowExplorer={() => handleExplorerVisibleChange(true)}
                    />
                  </Allotment.Pane>
                  {/*右工具区域*/}
                </Allotment>
              </Allotment.Pane>
              {/*底部工具栏*/}
              <Allotment.Pane visible={openBottomToolbarWindow} preferredSize={400}>
                <BottomToolbarComponent onUpdate={handleUpdateBottomToolbarWindow} />
              </Allotment.Pane>
            </Allotment>
          </Allotment>
        </div>

        {/* 小说设置弹窗 */}
        <NovelSettings
          open={novelSettings.visible}
          chapterFilePath={novelSettings.chapterFilePath}
          onClose={() => setNovelSettings((prev) => ({ ...prev, visible: false }))}
          onSave={async (data) => {
            try {
              // eslint-disable-next-line @typescript-eslint/ban-ts-comment
              // @ts-ignore
              const success = await window.api.updateChapterFile(
                novelSettings.chapterFilePath,
                JSON.stringify(data, null, 2)
              )
              if (success) {
                core.bus.emit('novel-settings:saved', {
                  chapterFilePath: novelSettings.chapterFilePath,
                  data
                })
              }
              return success
            } catch (error) {
              console.error('保存小说设置失败:', error)
              return false
            }
          }}
        />
        {/* 最近工作区弹窗 */}
        <ModalDialog
          open={showWorkspaceHistory}
          title="最近工作区"
          width={560}
          onClose={() => setShowWorkspaceHistory(false)}
        >
          <WorkspaceHistoryList
            history={workspaceHistory}
            onOpen={(path) => {
              setShowWorkspaceHistory(false)
              void openWorkspace(path)
            }}
            onRemove={handleRemoveWorkspaceHistory}
            onClear={handleClearWorkspaceHistory}
          />
        </ModalDialog>
        <ModalDialog
          open={infoDialog !== null}
          title={infoDialog?.title ?? ''}
          onClose={() => setInfoDialog(null)}
        >
          {infoDialog?.content}
        </ModalDialog>
      </div>
    </LoreProvider>
  )
}

export default App
