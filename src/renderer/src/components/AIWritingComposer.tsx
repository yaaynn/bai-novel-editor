import type { JSX, ReactNode } from 'react'
import Icon from '@mdi/react'
import { mdiSend, mdiStop } from '@mdi/js'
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
    <div className='shrink-0 border-t border-base-300 bg-base-100 p-3'>
      {/* 引用区：已附加的选区、章节与设定 */}
      {references}

      <div className='overflow-hidden rounded-xl border border-base-300 bg-base-100 shadow-sm'>
        <textarea
          aria-label='写作要求'
          rows={2}
          maxLength={AI_WRITING_MAX_INPUT_LENGTH}
          value={value}
          className='textarea textarea-ghost field-sizing-content max-h-36 w-full resize-none px-3 py-2.5'
          placeholder='输入写作要求；留空发送将按上下文续写，输入 @ 引用设定'
          onChange={(event) => onChange(event.target.value)}
          onFocus={onFocus}
          onKeyDown={(event) => {
            // Enter 发送，Shift+Enter 换行
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              onSend()
            }
          }}
        />

        {children && (
          <div className='border-t border-base-300 px-2 py-1.5'>{children}</div>
        )}

        <div className='flex items-center justify-between border-t border-base-300 px-2 py-1.5'>
          <span className='min-w-0 truncate text-[11px] text-base-content/45'>
            {selectionLength > 0 ? `参考选中 ${selectionLength} 字` : '未选中文本'}
            {usageSummary ? ` · ${usageSummary}` : ''}
          </span>
          {streaming ? (
            <button type='button' className='btn btn-error btn-sm' onClick={onStop}>
              <Icon path={mdiStop} size={0.7} aria-hidden />
              停止
            </button>
          ) : (
            <button
              type='button'
              className='btn btn-primary btn-sm'
              onClick={onSend}
              disabled={disabled}
            >
              <Icon path={mdiSend} size={0.7} aria-hidden />
              发送
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
