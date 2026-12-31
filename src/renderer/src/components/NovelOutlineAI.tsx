import { JSX, useEffect, useState } from 'react'
import { ModalDialog } from './ModalDialog'
import { message } from './notifications'
import { useToolAIWriting } from '../tools/useToolAIWriting'
import type { VolumeInfo } from '../types/novel'

/** AI 大纲动作 */
type OutlineAIMode = 'polish' | 'continue' | 'detail' | 'check'

/** 动作说明：既是按钮文案，也是拼入提示词的要求 */
const AI_ACTIONS: Array<{ value: OutlineAIMode; label: string; instruction: string }> = [
  {
    value: 'polish',
    label: '完善大纲',
    instruction: '在保留已有内容的基础上完善大纲，补全主线、冲突、转折和人物目标。'
  },
  {
    value: 'continue',
    label: '续写',
    instruction: '紧接当前大纲继续往下写，不要重复已有内容。'
  },
  {
    value: 'detail',
    label: '细化情节',
    instruction: '把当前大纲细化为可执行的情节节点，保留原有结构。'
  },
  {
    value: 'check',
    label: '检查逻辑',
    instruction:
      '检查当前大纲的逻辑、节奏和人物动机问题，输出问题清单与修改建议，不要直接改写大纲。'
  }
]

/** 大纲生成的系统提示词：工具模式，主进程不会追加正文写作指令 */
const OUTLINE_SYSTEM_PROMPT =
  '你是小说大纲策划助手。请根据用户提供的小说信息与已有大纲，直接输出 Markdown 格式的大纲文本。要求：结构清晰，使用标题和列表；不要输出解释、前言或代码块围栏；与已有设定保持一致。'

interface NovelOutlineAIProps {
  /** 弹窗是否显示 */
  open: boolean
  /** 小说名称 */
  novelName: string
  /** 当前编辑目标名称 */
  targetLabel: string
  /** 当前目标的卷 id；为空表示总大纲 */
  targetVolumeId: string | null
  /** 全书卷列表：用于提供章节结构 */
  volumes: VolumeInfo[]
  /** 全书总大纲：编辑卷大纲时作为背景 */
  overallOutline?: string
  /** 当前目标已有大纲（含未保存内容） */
  currentOutline: string
  /** 关闭弹窗 */
  onClose: () => void
  /** 把生成结果插入到光标处 */
  onInsert: (text: string) => void
  /** 用生成结果替换当前大纲 */
  onReplace: (text: string) => void
}

/** 把卷与章节整理成提示词里的结构清单 */
function buildVolumeStructure(volumes: VolumeInfo[]): string {
  if (volumes.length === 0) return '暂无卷与章节'
  return volumes
    .map((volume, index) => {
      const chapters = volume.chapters.map((chapter) => `  - ${chapter.title}`).join('\n')
      return `${index + 1}. ${volume.title}\n${chapters || '  - 暂无章节'}`
    })
    .join('\n')
}

/** 组装本次生成的用户提示词 */
function buildUserPrompt(options: {
  novelName: string
  targetLabel: string
  targetVolumeId: string | null
  volumes: VolumeInfo[]
  overallOutline?: string
  currentOutline: string
  actionInstruction: string
  customInstruction: string
}): string {
  const sections = [
    `小说名：${options.novelName}`,
    `当前编辑目标：${options.targetLabel}`,
    `全书卷章节结构：\n${buildVolumeStructure(options.volumes)}`
  ]

  // 编辑卷大纲时补充全书总大纲，帮助保持整体一致
  if (options.targetVolumeId) {
    const overall = options.overallOutline?.trim() || '（未填写）'
    sections.push(`全书总大纲：\n${overall}`)
  }

  sections.push(`当前目标已有大纲：\n${options.currentOutline.trim() || '（尚未填写）'}`)
  sections.push(
    `本次要求：\n${options.actionInstruction}${
      options.customInstruction.trim() ? `\n补充要求：${options.customInstruction.trim()}` : ''
    }`
  )
  return sections.join('\n\n')
}

/**
 * AI 大纲助手：根据小说结构与已有大纲流式生成内容。
 * 生成结果不会自动覆盖，需用户选择插入或替换。
 */
export const NovelOutlineAI = (props: NovelOutlineAIProps): JSX.Element => {
  const [mode, setMode] = useState<OutlineAIMode>('polish')
  const [instruction, setInstruction] = useState('')
  const [confirmReplace, setConfirmReplace] = useState(false)
  const ai = useToolAIWriting()

  useEffect(() => {
    if (props.open) return
    setMode('polish')
    setInstruction('')
    setConfirmReplace(false)
  }, [props.open])

  /** 开始生成 */
  const handleGenerate = (): void => {
    const action = AI_ACTIONS.find((item) => item.value === mode) ?? AI_ACTIONS[0]
    const userPrompt = buildUserPrompt({
      novelName: props.novelName,
      targetLabel: props.targetLabel,
      targetVolumeId: props.targetVolumeId,
      volumes: props.volumes,
      overallOutline: props.overallOutline,
      currentOutline: props.currentOutline,
      actionInstruction: action.instruction,
      customInstruction: instruction
    })

    void ai.generate({
      systemPrompt: OUTLINE_SYSTEM_PROMPT,
      userPrompt,
      temperature: 0.8,
      maxTokens: 3000,
      onError: (error) => message.error(error)
    })
  }

  /** 关闭弹窗：未完成的生成会在组件卸载时取消 */
  const handleClose = (): void => {
    ai.cancel()
    props.onClose()
  }

  /** 插入到当前光标处 */
  const handleInsert = (): void => {
    const text = ai.streamText.trim()
    if (!text) return
    props.onInsert(text)
    props.onClose()
  }

  /** 覆盖当前目标的大纲 */
  const handleReplace = (): void => {
    const text = ai.streamText.trim()
    if (!text) return
    props.onReplace(text)
    props.onClose()
  }

  return (
    <ModalDialog
      open={props.open}
      title={`AI 大纲助手 · ${props.targetLabel}`}
      width={760}
      onClose={handleClose}
    >
      <div className="flex flex-col gap-3">
        <div className="text-xs text-ai-muted">
          根据小说信息与已有大纲生成内容，结果不会自动覆盖当前大纲。
        </div>

        {/* 生成动作 */}
        <div className="join w-fit" role="group" aria-label="大纲生成方式">
          {AI_ACTIONS.map((item) => (
            <button
              key={item.value}
              type="button"
              className={`btn btn-sm join-item ${mode === item.value ? 'btn-active' : ''}`}
              aria-pressed={mode === item.value}
              onClick={() => setMode(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* 自定义要求 */}
        <textarea
          className="textarea textarea-sm w-full"
          aria-label="补充生成要求"
          value={instruction}
          onChange={(event) => setInstruction(event.target.value)}
          placeholder="可选：补充本次生成要求，例如“重点写主角与管家的对峙”"
          rows={3}
        />

        <div className="flex items-center justify-between">
          <div className="text-xs text-ai-muted">使用默认 AI 配置</div>
          {ai.streaming ? (
            <button type="button" className="btn btn-error btn-sm" onClick={ai.cancel}>
              停止生成
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" onClick={handleGenerate}>
              开始生成
            </button>
          )}
        </div>

        {/* 流式结果 */}
        <textarea
          className="textarea textarea-sm w-full"
          aria-label="生成结果"
          value={ai.streamText}
          readOnly
          placeholder="生成结果会显示在这里"
          rows={12}
        />

        <div className="flex items-center justify-end gap-2">
          <button type="button" className="btn btn-sm" onClick={handleClose}>
            关闭
          </button>
          {mode !== 'check' ? (
            <button
              type="button"
              className="btn btn-sm"
              disabled={ai.streaming || !ai.streamText.trim()}
              onClick={() => setConfirmReplace(true)}
            >
              替换当前大纲
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={ai.streaming || !ai.streamText.trim()}
            onClick={handleInsert}
          >
            插入到光标
          </button>
        </div>
      </div>
      <ModalDialog
        open={confirmReplace}
        title="替换当前大纲"
        onClose={() => setConfirmReplace(false)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setConfirmReplace(false)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-error btn-sm"
              onClick={() => {
                handleReplace()
                setConfirmReplace(false)
              }}
            >
              替换
            </button>
          </>
        }
      >
        <p>将用 AI 结果覆盖当前目标的大纲，确定替换吗？</p>
      </ModalDialog>
    </ModalDialog>
  )
}
