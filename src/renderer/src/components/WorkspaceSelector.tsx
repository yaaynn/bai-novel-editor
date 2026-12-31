import Icon from '@mdi/react'
import { mdiFolderOpenOutline } from '@mdi/js'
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
    <div
      data-testid='workspace-selector'
      className='relative flex min-h-screen w-screen items-center justify-center overflow-hidden bg-base-200 px-5'
    >
      <div className='absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(99,102,241,0.10),transparent_28%),radial-gradient(circle_at_82%_78%,rgba(14,165,233,0.08),transparent_24%)]' />
      {/* 欢迎页也提供主题切换，避免进入工作区前无法切换 */}
      <div className='absolute right-5 top-5 z-10'>
        <ThemeToggle />
      </div>

      <div className='relative z-[1] w-[720px] max-w-full overflow-hidden rounded-[24px] border border-base-300 bg-base-100 shadow-[var(--ne-editor-shadow)]'>
        <div className='grid min-h-[440px] md:grid-cols-[250px_1fr]'>
          <div className='flex flex-col justify-between border-b border-base-300 bg-base-200/70 p-7 md:border-b-0 md:border-r'>
            <div>
              <div className='mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-content shadow-lg shadow-primary/20'>
                <Icon path={mdiFolderOpenOutline} size={1} aria-hidden />
              </div>
              <h1 className='text-2xl font-bold tracking-tight text-base-content'>小说编辑器</h1>
              <p className='mt-2 text-sm leading-6 text-base-content/60'>
                一个安静的写作工作台，专注章节、人物与故事世界。
              </p>
            </div>
            <p className='hidden text-xs leading-5 text-base-content/45 md:block'>
              工作区只是本地文件夹，不会上传或改变原始内容。
            </p>
          </div>

          <div className='flex min-w-0 flex-col p-6 md:p-7'>
            <p className='mb-3 text-sm font-semibold text-base-content'>选择工作区</p>
            <button
              type='button'
              aria-label='选择工作区'
              className='btn btn-primary h-12 w-full justify-start gap-3 rounded-xl px-4 text-left shadow-md shadow-primary/15'
              disabled={props.isLoading}
              onClick={handleSelectWorkspace}
            >
              {props.isLoading ? (
                <span className='loading loading-spinner loading-sm' />
              ) : (
                <Icon path={mdiFolderOpenOutline} size={0.75} aria-hidden />
              )}
              <span className='flex-1'>选择一个文件夹作为您的工作区</span>
            </button>
            <p className='mt-2 text-xs text-base-content/45'>
              可在弹窗中创建新文件夹
            </p>

            <div className='mt-5 min-h-0 flex-1 border-t border-base-300 pt-4'>
              <WorkspaceHistoryList
                history={props.history}
                onOpen={props.onOpenHistory}
                onRemove={props.onRemoveHistory}
                onClear={props.onClearHistory}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
