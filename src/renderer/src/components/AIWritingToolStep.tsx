/**
 * AI 写作工具步骤卡片。
 * 展示工具名称、参数摘要与结果；动作类工具在待确认时显示操作按钮。
 */
import type { JSX } from 'react'
import Icon from '@mdi/react'
import {
  mdiCheckCircleOutline,
  mdiCloseCircleOutline,
  mdiHelpCircleOutline,
  mdiStopCircleOutline
} from '@mdi/js'
import { AI_WRITING_TOOL_LABELS, type AIWritingToolName } from '../../../utils/ai-writing'

/** 步骤状态：执行中 / 完成 / 失败 / 等待确认 / 已拒绝 */
export type AIWritingToolStepStatus = 'running' | 'done' | 'error' | 'pending' | 'rejected'

/** 一个工具调用步骤 */
export interface AIWritingToolStepData {
  /** 模型生成的工具调用 id */
  id: string
  /** 工具名称 */
  name: string
  /** 原始 JSON 参数 */
  args: string
  status: AIWritingToolStepStatus
  /** 结果摘要或失败原因 */
  summary?: string
}

interface AIWritingToolStepProps {
  step: AIWritingToolStepData
  /** 生成仍在进行时才允许确认或拒绝 */
  canConfirm: boolean
  onConfirm: () => void
  onReject: () => void
}

/** 把原始参数压缩成一行摘要，避免卡片过高 */
function describeArguments(step: AIWritingToolStepData): string {
  let parsed: Record<string, unknown> = {}
  try {
    const value: unknown = JSON.parse(step.args || '{}')
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      parsed = value as Record<string, unknown>
    }
  } catch {
    // 参数非法时退回原始文本
  }

  if (step.name === 'insert_text') {
    const content = typeof parsed.content === 'string' ? parsed.content : ''
    const target = parsed.target === 'selection' ? '替换选区' : '插入光标处'
    const preview = content.replace(/\s+/g, ' ').trim()
    return `${target}：${preview.length > 40 ? `${preview.slice(0, 40)}…` : preview || '（空）'}`
  }

  const parts = ['keyword', 'title', 'file']
    .map((key) => (typeof parsed[key] === 'string' ? String(parsed[key]) : ''))
    .filter(Boolean)
  if (parts.length > 0) return parts.join(' · ')

  const compact = step.args.replace(/\s+/g, ' ').trim()
  return compact === '{}' ? '无参数' : compact.slice(0, 60)
}

/** 根据状态选择图标与颜色 */
function renderStatusIcon(status: AIWritingToolStepStatus): JSX.Element {
  if (status === 'running')
    return (
      <span
        className='loading loading-spinner loading-xs text-primary'
        role='status'
        aria-label='执行中'
      />
    )
  if (status === 'done')
    return (
      <Icon path={mdiCheckCircleOutline} size={0.65} className='text-success' aria-label='已完成' />
    )
  if (status === 'error')
    return (
      <Icon path={mdiCloseCircleOutline} size={0.65} className='text-error' aria-label='执行失败' />
    )
  if (status === 'pending')
    return (
      <Icon
        path={mdiHelpCircleOutline}
        size={0.65}
        className='text-warning'
        aria-label='等待确认'
      />
    )
  return (
    <Icon
      path={mdiStopCircleOutline}
      size={0.65}
      className='text-base-content/40'
      aria-label='已拒绝'
    />
  )
}

/** 工具步骤卡片 */
export const AIWritingToolStep = ({
  step,
  canConfirm,
  onConfirm,
  onReject
}: AIWritingToolStepProps): JSX.Element => {
  const label = AI_WRITING_TOOL_LABELS[step.name as AIWritingToolName] ?? step.name
  const argsText = describeArguments(step)

  return (
    <div className='rounded-md border border-base-300 bg-base-100 px-2 py-1.5'>
      <div className='flex min-w-0 items-center gap-1.5 text-[11px]'>
        {renderStatusIcon(step.status)}
        <span className='shrink-0 font-medium text-base-content/70'>{label}</span>
        <span className='min-w-0 truncate text-base-content/50' title={argsText}>
          {argsText}
        </span>
      </div>

      {step.summary && (
        <div
          className='mt-1 line-clamp-3 whitespace-pre-wrap break-words text-[11px] text-base-content/60'
          title={step.summary.length > 180 ? step.summary : undefined}
        >
          {step.summary}
        </div>
      )}

      {step.status === 'pending' && (
        <div className='mt-1.5 flex justify-end gap-1'>
          <button
            type='button'
            className='btn btn-ghost btn-xs'
            onClick={onReject}
            disabled={!canConfirm}
          >
            拒绝
          </button>
          <button
            type='button'
            className='btn btn-primary btn-xs'
            onClick={onConfirm}
            disabled={!canConfirm}
          >
            确认写入
          </button>
        </div>
      )}
    </div>
  )
}
