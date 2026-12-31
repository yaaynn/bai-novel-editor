import { useState, type JSX } from 'react'
import Icon from '@mdi/react'
import { mdiDeleteOutline, mdiFolderOpenOutline } from '@mdi/js'
import { formatLastOpened } from '../utils/workspaceHistory'
import type { WorkspaceHistoryItem } from '../../../utils/workspace'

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
  // 清空操作改为行内二次确认，避免引入 antd Popconfirm
  const [confirmClear, setConfirmClear] = useState(false)

  return (
    <div className='w-full text-left'>
      <div className='mb-2 flex items-center justify-between gap-2'>
        <span className='text-xs text-base-content/60'>最近打开</span>
        {history.length > 0 &&
          (confirmClear ? (
            <div className='flex items-center gap-1'>
              <span className='text-xs text-base-content/60'>确定清空？</span>
              <button
                type='button'
                className='btn btn-error btn-xs'
                onClick={() => {
                  onClear()
                  setConfirmClear(false)
                }}
              >
                清空
              </button>
              <button
                type='button'
                className='btn btn-ghost btn-xs'
                onClick={() => setConfirmClear(false)}
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type='button'
              className='btn btn-ghost btn-xs text-base-content/60'
              onClick={() => setConfirmClear(true)}
            >
              清空
            </button>
          ))}
      </div>

      {history.length === 0 ? (
        <div className='py-3 text-center text-xs text-base-content/50'>暂无历史记录</div>
      ) : (
        <div className='flex max-h-[260px] flex-col gap-2 overflow-y-auto pr-1'>
          {history.map((item) => (
            <div
              key={item.path}
              className='group flex cursor-pointer items-center gap-3 rounded-box border border-base-300 bg-base-100 px-3 py-2 transition-colors hover:border-primary/40 hover:bg-base-200'
              onClick={() => onOpen(item.path)}
            >
              <Icon path={mdiFolderOpenOutline} size={0.75} className='shrink-0 text-primary' aria-hidden />
              <div className='min-w-0 flex-1'>
                <div className='truncate text-sm text-base-content'>{item.name}</div>
                <div className='truncate text-xs text-base-content/50' title={item.path}>
                  {item.path}
                </div>
              </div>
              <span className='shrink-0 text-xs text-base-content/50'>
                {formatLastOpened(item.lastOpenedAt)}
              </span>
              <button
                type='button'
                className='btn btn-ghost btn-xs btn-circle text-base-content/40 hover:text-error'
                title='从历史中移除'
                onClick={(event) => {
                  // 阻止冒泡，避免触发整行的“打开工作区”
                  event.stopPropagation()
                  onRemove(item.path)
                }}
              >
                <Icon path={mdiDeleteOutline} size={0.75} aria-hidden />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
