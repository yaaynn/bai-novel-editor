import { JSX, useEffect, useState, useCallback } from 'react'
import { TopMenu } from './components/TopMenu'
import { menus } from './configs/menus'
import { TreeDataNode } from 'antd'
import { Explorer } from './components/Explorer'
import { MainEditWindow } from './components/MainEditWindow'
import { NovelSettings } from './components/NovelSettings'
import { Allotment } from 'allotment'
import { BottomToolbarComponent } from './components/BottomToolbarComponent'
import { WorkspaceSelector } from './components/WorkspaceSelector'
import { LocalStorageKeys } from './utils/LocalStorageKeys'

function App(): JSX.Element {
  // 工作区路径
  const [workspacePath, setWorkspacePath] = useState<string | undefined>(undefined)
  // 文件树数据
  const [treeDataNode, setTreeDataNode] = useState<TreeDataNode | undefined>(undefined)
  // 是否正在加载
  const [isLoading, setIsLoading] = useState<boolean>(false)
  // 是否显示底部工具栏
  const [openBottomToolbarWindow, setOpenBottomToolbarWindow] = useState<boolean>(false)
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

  // 加载工作区
  const loadWorkspace = useCallback((path: string): void => {
    setIsLoading(true)
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    window.api.getDirectoryTree(path).then((treeData) => {
      setTreeDataNode(treeData)
      setWorkspacePath(path)
      setIsLoading(false)
    }).catch(() => {
      setIsLoading(false)
    })
  }, [])

  // 刷新文件树
  const refreshFileTree = useCallback((): void => {
    if (workspacePath) {
      loadWorkspace(workspacePath)
    }
  }, [workspacePath, loadWorkspace])

  // 工作区选中回调
  const handleWorkspaceSelected = (path: string): void => {
    loadWorkspace(path)
  }

  // 初始化：检查是否有保存的工作区
  useEffect(() => {
    const savedPath = localStorage.getItem(LocalStorageKeys.WORKSPACE_PATH)
    if (savedPath) {
      loadWorkspace(savedPath)
    }
  }, [])

  // 未选择工作区时显示选择器
  if (!workspacePath) {
    return <WorkspaceSelector onWorkspaceSelected={handleWorkspaceSelected} isLoading={isLoading} />
  }

  return (
    <div className={'h-screen w-screen relative'}>
      <div className={'w-full'}>
        <TopMenu menuItems={menus} />
      </div>
      <Allotment minSize={100}>
        {/*顶部菜单*/}
        <Allotment.Pane preferredSize={300} className={'h-full'}>
          <Explorer
            fileTreeDataNode={treeDataNode ? [treeDataNode] : []}
            workspacePath={workspacePath}
            onRefresh={refreshFileTree}
            onChangeWorkspace={() => {
              // 清除工作区，回到选择界面
              localStorage.removeItem(LocalStorageKeys.WORKSPACE_PATH)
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
                <MainEditWindow />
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

      {/* 小说设置弹窗 */}
      <NovelSettings
        open={novelSettings.visible}
        chapterFilePath={novelSettings.chapterFilePath}
        onClose={() => setNovelSettings(prev => ({ ...prev, visible: false }))}
        onSave={async (data) => {
          try {
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            return await window.api.updateChapterFile(
              novelSettings.chapterFilePath,
              JSON.stringify(data, null, 2)
            )
          } catch (error) {
            console.error('保存小说设置失败:', error)
            return false
          }
        }}
      />
    </div>
  )
}

export default App
