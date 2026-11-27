import type { JSX, ReactNode } from 'react'
import { Button, Input } from 'antd'
import { SendOutlined, StopOutlined } from '@ant-design/icons'
import { AI_WRITING_MAX_INPUT_LENGTH } from '../../../utils/ai-writing'

interface AIWritingComposerProps {
  /** 输入框内容 */
  value: string
  onChange: (value: string) => void
  /** 发送当前输入；内容为空时由面板按上下文续写 */
  onSend: () => void
  /** 停止当前生成 */
  onStop: () => void
  /** 是否正在生成：生成中显示停止按钮 */
  streaming: boolean
  /** 未配置服务时禁用发送 */
  disabled?: boolean
  /** 正文中选中的字数，只用于提示 */
  selectionLength: number
  /** 输入框下方的快捷设置区（模式、提供商、模型等） */
  children?: ReactNode
  /** 聚焦输入框时刷新选区提示 */
  onFocus?: () => void
}

/**
 * AI 写作输入框。
 * 只负责输入与发送交互，设置项通过 children 传入，方便后续独立调整布局。
 */
export const AIWritingComposer = ({
  value,
  onChange,
  onSend,
  onStop,
  streaming,
  disabled = false,
  selectionLength,
  children,
  onFocus
}: AIWritingComposerProps): JSX.Element => {
  return (
    <div className='shrink-0 border-t border-gray-200 p-2'>
      <Input.TextArea
        autoSize={{ minRows: 2, maxRows: 5 }}
        maxLength={AI_WRITING_MAX_INPUT_LENGTH}
        value={value}
        placeholder='输入写作要求；留空发送将按上下文续写'
        onChange={(event) => onChange(event.target.value)}
        onFocus={onFocus}
        onPressEnter={(event) => {
          // Enter 发送，Shift+Enter 换行
          if (!event.shiftKey) {
            event.preventDefault()
            onSend()
          }
        }}
      />

      {/* 快捷设置：模式、提供商与模型 */}
      {children && <div className='mt-2'>{children}</div>}

      <div className='mt-1.5 flex items-center justify-between'>
        <span className='text-[11px] text-gray-400'>
          {selectionLength > 0 ? `参考选中 ${selectionLength} 字` : '未选中文本'}
        </span>
        {streaming ? (
          <Button danger size='small' icon={<StopOutlined />} onClick={onStop}>
            停止
          </Button>
        ) : (
          <Button type='primary' size='small' icon={<SendOutlined />} onClick={onSend} disabled={disabled}>
            发送
          </Button>
        )}
      </div>
    </div>
  )
}
