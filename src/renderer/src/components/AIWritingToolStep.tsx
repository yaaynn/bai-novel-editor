/**
 * AI 写作工具步骤卡片。
 * 展示工具名称、参数摘要与结果；动作类工具在待确认时显示操作按钮。
 */
import type { JSX } from 'react'
import { Button, Tooltip } from 'antd'
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  LoadingOutlined,
  QuestionCircleOutlined,
  StopOutlined
} from '@ant-design/icons'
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
  if (status === 'running') return <LoadingOutlined className='text-indigo-500' />
  if (status === 'done') return <CheckCircleOutlined className='text-green-500' />
  if (status === 'error') return <CloseCircleOutlined className='text-red-500' />
  if (status === 'pending') return <QuestionCircleOutlined className='text-amber-500' />
  return <StopOutlined className='text-gray-400' />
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
    <div className='rounded-md border border-gray-200 bg-white px-2 py-1.5'>
      <div className='flex min-w-0 items-center gap-1.5 text-[11px]'>
        {renderStatusIcon(step.status)}
        <span className='shrink-0 font-medium text-gray-600'>{label}</span>
        <Tooltip title={argsText}>
          <span className='min-w-0 truncate text-gray-400'>{argsText}</span>
        </Tooltip>
      </div>

      {step.summary && (
        <Tooltip title={step.summary.length > 180 ? step.summary : undefined}>
          <div className='mt-1 line-clamp-3 whitespace-pre-wrap break-words text-[11px] text-gray-500'>
            {step.summary}
          </div>
        </Tooltip>
      )}

      {step.status === 'pending' && (
        <div className='mt-1.5 flex justify-end gap-1'>
          <Button size='small' onClick={onReject} disabled={!canConfirm}>
            拒绝
          </Button>
          <Button size='small' type='primary' onClick={onConfirm} disabled={!canConfirm}>
            确认写入
          </Button>
        </div>
      )}
    </div>
  )
}
