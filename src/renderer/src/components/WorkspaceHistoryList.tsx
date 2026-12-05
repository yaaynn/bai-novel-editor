import { DeleteOutlined, FolderOpenOutlined } from '@ant-design/icons'
import { Button, Popconfirm, Tooltip, Typography } from 'antd'
import { JSX } from 'react'
import { formatLastOpened } from '../utils/workspaceHistory'
import type { WorkspaceHistoryItem } from '../../../utils/workspace'

const { Text } = Typography

export interface WorkspaceHistoryListProps {
  /** 历史记录（已按最后打开时间排序） */
  history: WorkspaceHistoryItem[]
  /** 打开指定工作区 */
  onOpen: (path: string) => void
  /** 从历史中移除指定工作区 */
  onRemove: (path: string) => void
  /** 清空全部历史 */
  onClear: () => void
}

/** 工作区历史列表：工作区选择页与“最近工作区”弹窗共用 */
export const WorkspaceHistoryList = (props: WorkspaceHistoryListProps): JSX.Element => {
  const { history, onOpen, onRemove, onClear } = props

  return (
    <div className='w-full text-left'>
      <div className='flex items-center justify-between mb-2'>
        <Text type='secondary' className='text-xs'>
          最近打开
        </Text>
        {history.length > 0 && (
          <Popconfirm
            title='清空工作区历史？'
            description='只会清除记录，不会删除任何文件。'
            okText='清空'
            cancelText='取消'
            onConfirm={onClear}
          >
            <Button type='link' size='small'>
              清空
            </Button>
          </Popconfirm>
        )}
      </div>

      {history.length === 0 ? (
        <div className='py-3 text-center'>
          <Text type='secondary' className='text-xs'>
            暂无历史记录
          </Text>
        </div>
      ) : (
        <div className='flex flex-col gap-2 max-h-[260px] overflow-y-auto pr-1'>
          {history.map((item) => (
            <div
              key={item.path}
              className='group flex items-center gap-3 rounded-lg border border-gray-200 px-3 py-2 cursor-pointer transition-colors hover:border-blue-400 hover:bg-blue-50'
              onClick={() => onOpen(item.path)}
            >
              <FolderOpenOutlined className='text-blue-500 shrink-0' />
              <div className='min-w-0 flex-1'>
                <div className='text-sm text-gray-800 truncate'>{item.name}</div>
                <Tooltip title={item.path}>
                  <div className='text-xs text-gray-400 truncate'>{item.path}</div>
                </Tooltip>
              </div>
              <span className='text-xs text-gray-400 shrink-0'>
                {formatLastOpened(item.lastOpenedAt)}
              </span>
              <Tooltip title='从历史中移除'>
                <Button
                  type='text'
                  size='small'
                  icon={<DeleteOutlined />}
                  onClick={(event) => {
                    // 阻止冒泡，避免触发整行的“打开工作区”
                    event.stopPropagation()
                    onRemove(item.path)
                  }}
                />
              </Tooltip>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
