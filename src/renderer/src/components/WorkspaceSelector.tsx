import { FolderOpenOutlined } from '@ant-design/icons'
import { JSX } from 'react'
import { WorkspaceHistoryList } from './WorkspaceHistoryList'
import { ThemeToggle } from './ThemeToggle'
import type { WorkspaceHistoryItem } from '../../../utils/workspace'

export interface WorkspaceSelectorProps {
  /** 工作区历史（最近打开的工作区） */
  history: WorkspaceHistoryItem[]
  /** 选择一个新工作区 */
  onWorkspaceSelected: (path: string) => void
  /** 打开历史中的工作区 */
  onOpenHistory: (path: string) => void
  /** 从历史中移除工作区 */
  onRemoveHistory: (path: string) => void
  /** 清空历史 */
  onClearHistory: () => void
  isLoading?: boolean
}

/** 工作区选择页：DaisyUI 卡片式欢迎界面 */
export const WorkspaceSelector = (props: WorkspaceSelectorProps): JSX.Element => {
  // 选择工作区：历史记录由 App 统一写入
  const handleSelectWorkspace = (): void => {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    window.api.openDirectoryDialog().then((selectedPath: string | undefined) => {
      if (selectedPath) {
        props.onWorkspaceSelected(selectedPath)
      }
    })
  }

  return (
    <div className='relative flex min-h-screen w-screen items-center justify-center bg-base-200 px-4'>
      {/* 欢迎页也提供主题切换，避免进入工作区前无法切换 */}
      <div className='absolute right-4 top-4'>
        <ThemeToggle />
      </div>

      <div className='card w-[560px] max-w-full bg-base-100 shadow-xl'>
        <div className='card-body items-center px-8 py-8 text-center'>
          <div className='mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary'>
            <FolderOpenOutlined className='text-3xl' />
          </div>
          <h1 className='text-2xl font-bold text-base-content'>小说编辑器</h1>
          <p className='mt-1 text-sm text-base-content/60'>选择一个文件夹作为您的工作区</p>

          <button
            type='button'
            className='btn btn-primary btn-lg mt-3'
            disabled={props.isLoading}
            onClick={handleSelectWorkspace}
          >
            {props.isLoading ? (
              <span className='loading loading-spinner loading-sm' />
            ) : (
              <FolderOpenOutlined />
            )}
            选择工作区
          </button>

          {/* 最近打开的工作区历史 */}
          <div className='mt-6 w-full border-t border-base-300 pt-4'>
            <WorkspaceHistoryList
              history={props.history}
              onOpen={props.onOpenHistory}
              onRemove={props.onRemoveHistory}
              onClear={props.onClearHistory}
            />
          </div>

          <p className='mt-4 text-xs text-base-content/50'>
            提示：在弹出的窗口中可以点击「新建文件夹」按钮创建新目录
          </p>
        </div>
      </div>
    </div>
  )
}
