import { FolderOpenOutlined } from '@ant-design/icons'
import { Button, Card, Typography } from 'antd'
import { JSX } from 'react'
import { WorkspaceHistoryList } from './WorkspaceHistoryList'
import type { WorkspaceHistoryItem } from '../utils/workspaceHistory'

const { Text } = Typography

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
    <div className='h-screen w-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100'>
      <Card className='w-[520px] shadow-lg'>
        <div className='py-4 text-center'>
          <div className='mb-6'>
            <FolderOpenOutlined className='text-6xl text-blue-500 mb-4' />
            <h1 className='text-2xl font-bold text-gray-800 mb-2'>小说编辑器</h1>
            <Text type='secondary'>选择一个文件夹作为您的工作区</Text>
          </div>

          <Button
            type='primary'
            size='large'
            icon={<FolderOpenOutlined />}
            onClick={handleSelectWorkspace}
            loading={props.isLoading}
            className='h-12 px-8'
          >
            选择工作区
          </Button>

          {/* 最近打开的工作区历史 */}
          <div className='mt-6 border-t border-gray-100 pt-4'>
            <WorkspaceHistoryList
              history={props.history}
              onOpen={props.onOpenHistory}
              onRemove={props.onRemoveHistory}
              onClear={props.onClearHistory}
            />
          </div>

          <div className='mt-4'>
            <Text type='secondary' className='text-xs'>
              提示：在弹出的窗口中可以点击「新建文件夹」按钮创建新目录
            </Text>
          </div>
        </div>
      </Card>
    </div>
  )
}
