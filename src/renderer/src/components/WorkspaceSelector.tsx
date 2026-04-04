import { FolderOpenOutlined } from '@ant-design/icons'
import { Button, Card, Typography } from 'antd'
import { JSX } from 'react'
import { LocalStorageKeys } from '../utils/LocalStorageKeys'

const { Text } = Typography

export interface WorkspaceSelectorProps {
  onWorkspaceSelected: (path: string) => void
  isLoading?: boolean
}

// 选择工作区
const handleSelectWorkspace = (onWorkspaceSelected: (path: string) => void): void => {
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  window.api.openDirectoryDialog().then((selectedPath) => {
    if (selectedPath) {
      localStorage.setItem(LocalStorageKeys.WORKSPACE_PATH, selectedPath)
      onWorkspaceSelected(selectedPath)
    }
  })
}

export const WorkspaceSelector = (props: WorkspaceSelectorProps): JSX.Element => {
  return (
    <div className='h-screen w-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100'>
      <Card className='w-[420px] shadow-lg text-center'>
        <div className='py-6'>
          <div className='mb-8'>
            <FolderOpenOutlined className='text-6xl text-blue-500 mb-4' />
            <h1 className='text-2xl font-bold text-gray-800 mb-2'>小说编辑器</h1>
            <Text type='secondary'>选择一个文件夹作为您的工作区</Text>
          </div>

          <Button
            type='primary'
            size='large'
            icon={<FolderOpenOutlined />}
            onClick={() => handleSelectWorkspace(props.onWorkspaceSelected)}
            loading={props.isLoading}
            className='h-12 px-8'
          >
            选择工作区
          </Button>

          <div className='mt-6'>
            <Text type='secondary' className='text-xs'>
              提示：在弹出的窗口中可以点击「新建文件夹」按钮创建新目录
            </Text>
          </div>
        </div>
      </Card>
    </div>
  )
}
