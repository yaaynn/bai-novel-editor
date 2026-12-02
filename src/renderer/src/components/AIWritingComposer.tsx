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
  /** 会话累计用量提示，例如“会话 ≈ 1200 tokens” */
  usageSummary?: string
  /** 输入框上方的引用区：已附加的参考资料与 @ 设定建议 */
  references?: ReactNode
  /** 输入框下方的快捷设置区（模式、提供商、模型等） */
  children?: ReactNode
  /** 聚焦输入框时刷新选区提示 */
  onFocus?: () => void
}

/**
 * AI 写作输入框。
 * 只负责输入与发送交互，引用区与设置项通过 props 传入，方便独立调整布局。
 */
export const AIWritingComposer = ({
  value,
  onChange,
  onSend,
  onStop,
  streaming,
  disabled = false,
  selectionLength,
  usageSummary,
  references,
  children,
  onFocus
}: AIWritingComposerProps): JSX.Element => {
  return (
    <div className='shrink-0 border-t border-gray-200 p-2'>
      {/* 引用区：已附加的选区、章节与设定 */}
      {references}

      <Input.TextArea
        autoSize={{ minRows: 2, maxRows: 5 }}
        maxLength={AI_WRITING_MAX_INPUT_LENGTH}
        value={value}
        placeholder='输入写作要求；留空发送将按上下文续写，输入 @ 引用设定'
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
        <span className='min-w-0 truncate text-[11px] text-gray-400'>
          {selectionLength > 0 ? `参考选中 ${selectionLength} 字` : '未选中文本'}
          {usageSummary ? ` · ${usageSummary}` : ''}
        </span>
        {streaming ? (
          <Button danger size='small' icon={<StopOutlined />} onClick={onStop}>
            停止
          </Button>
        ) : (
          <Button
            type='primary'
            size='small'
            icon={<SendOutlined />}
            onClick={onSend}
            disabled={disabled}
          >
            发送
          </Button>
        )}
      </div>
    </div>
  )
}
