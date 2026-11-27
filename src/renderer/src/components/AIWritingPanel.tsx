import { useEffect, useState, type JSX } from 'react'
import { Button, Input, Segmented, Spin, Tooltip, message } from 'antd'
import {
  CloseOutlined,
  DownOutlined,
  EditOutlined,
  ThunderboltOutlined
} from '@ant-design/icons'
import type { EditorBridge } from '../editor/editor-bridge'
import type { LoreAISettings } from '../../../utils/lore-ai'
import {
  AI_WRITING_ACTION_LABELS,
  AI_WRITING_MAX_INSTRUCTION_LENGTH,
  AI_WRITING_SELECTION_ACTIONS,
  type AIWritingAction
} from '../../../utils/ai-writing'
import { LoreAISettingsPanel } from './LoreAISettingsPanel'

interface AIWritingPanelProps {
  /** 编辑器桥接：负责读取选区与写回结果 */
  bridge: EditorBridge
  /** 当前章节标题，帮助模型理解场景 */
  chapterTitle: string
  /** 关闭右侧面板 */
  onClose: () => void
}

/** 动作顺序：续写优先，自定义放最后 */
const ACTION_OPTIONS: AIWritingAction[] = ['continue', 'polish', 'expand', 'shorten', 'custom']

/** 每个动作的说明文字 */
const ACTION_HINTS: Record<AIWritingAction, string> = {
  continue: '根据光标前的内容自然续写，不需要选中文本。',
  polish: '润色选中的文本，让表达更顺畅，保持原意与篇幅。',
  expand: '扩写选中的文本，补充动作、环境或心理细节。',
  shorten: '缩写选中的文本，保留关键情节，压缩冗余描写。',
  custom: '按自定义要求处理选中文本；未选中时基于前文续写。'
}

/**
 * AI 写作面板：停靠在编辑器右侧，不遮挡正文。
 * 生成结果先在本面板预览，用户确认后才插入或替换正文。
 */
export const AIWritingPanel = ({
  bridge,
  chapterTitle,
  onClose
}: AIWritingPanelProps): JSX.Element => {
  // AI 服务设置由共用面板加载与保存，这里只保留最新结果用于判断是否可生成
  const [settings, setSettings] = useState<LoreAISettings | null>(null)
  // 服务配置默认折叠，只展示当前配置摘要
  const [settingsExpanded, setSettingsExpanded] = useState(false)

  // 当前写作动作与自定义要求
  const [action, setAction] = useState<AIWritingAction>('continue')
  const [instruction, setInstruction] = useState('')

  // 生成状态与结果
  const [generating, setGenerating] = useState(false)
  const [result, setResult] = useState('')
  // 生成时正文是否存在选区：决定主按钮是“替换”还是“插入”
  const [generatedHasSelection, setGeneratedHasSelection] = useState(false)
  // 打开面板时记录的选区信息，用于顶部提示
  const [selectionLength, setSelectionLength] = useState(0)

  // 当前写作任务的默认配置；未选择时回退第一套（与主进程一致）
  const activeProfile = settings
    ? settings.profiles.find((profile) => profile.id === settings.defaults.writing) ??
      settings.profiles[0]
    : undefined
  const configured = Boolean(activeProfile)

  // 当前默认提示词名称，折叠状态下也能看到
  const activePromptName = settings
    ? settings.prompts.writing.versions.find(
        (version) => version.id === settings.prompts.writing.defaultId
      )?.name ?? '内置版本'
    : '内置版本'

  // 面板挂载时读取一次选区，决定默认动作；切换章节时由外层重新挂载
  useEffect(() => {
    const snapshot = bridge.getSelectionSnapshot(0)
    const hasSelection = Boolean(snapshot?.hasSelection)
    setSelectionLength(snapshot?.selectionText.length ?? 0)
    setAction(hasSelection ? 'polish' : 'continue')
  }, [bridge])

  /** 切换动作时清空旧结果，避免把上一次生成内容误用在新动作上 */
  const handleActionChange = (value: string | number): void => {
    setAction(value as AIWritingAction)
    setResult('')
    setGeneratedHasSelection(false)
  }

  /** 调用 AI 生成写作内容 */
  const handleGenerate = async (): Promise<void> => {
    if (!configured) {
      message.warning('请先在 AI 配置中添加一个服务')
      return
    }

    const snapshot = bridge.getSelectionSnapshot()
    if (!snapshot) {
      message.warning('正文编辑器尚未就绪，请稍后再试')
      return
    }
    if (AI_WRITING_SELECTION_ACTIONS.includes(action) && !snapshot.hasSelection) {
      message.warning('请先在正文中选中要处理的文本')
      return
    }
    if (action === 'custom' && !instruction.trim()) {
      message.warning('请填写自定义写作要求')
      return
    }

    setGenerating(true)
    try {
      const response = await window.api.generateWritingWithAI({
        action,
        instruction: action === 'custom' ? instruction.trim() : undefined,
        selection: snapshot.selectionText,
        before: snapshot.before,
        after: snapshot.after,
        chapterTitle
      })
      if (!response.success || !response.text) {
        message.error(response.error || 'AI 写作失败')
        return
      }
      setResult(response.text)
      setGeneratedHasSelection(snapshot.hasSelection)
    } finally {
      setGenerating(false)
    }
  }

  /**
   * 写回正文：
   * replace 用结果替换当前选区；insert 在光标处插入，不改动已有选区。
   * 应用后保留面板并清空结果，方便连续生成。
   */
  const handleApply = (mode: 'replace' | 'insert'): void => {
    const text = result.trim()
    if (!text) return

    if (mode === 'replace') {
      const snapshot = bridge.getSelectionSnapshot(0)
      if (!snapshot?.hasSelection) {
        message.warning('正文中已没有选中的内容，请改用“插入到光标处”')
        return
      }
      bridge.replaceSelection(text)
    } else {
      bridge.insertText(text)
    }

    setResult('')
    setGeneratedHasSelection(false)
    message.success(mode === 'replace' ? '已替换选中内容' : '已插入到光标处')
  }

  // 主按钮：生成时有选区则替换，否则插入
  const primaryLabel = generatedHasSelection ? '替换选中内容' : '插入到光标处'
  const canApply = Boolean(result.trim()) && !generating

  return (
    <div className='flex h-full w-[360px] shrink-0 flex-col border-l border-gray-200 bg-white'>
      {/* 面板标题栏 */}
      <div className='flex shrink-0 items-center justify-between border-b border-gray-200 px-3 py-2'>
        <span className='flex items-center gap-2 text-sm font-medium text-gray-700'>
          <EditOutlined className='text-indigo-500' />
          AI 写作
        </span>
        <Tooltip title='关闭面板'>
          <Button size='small' type='text' icon={<CloseOutlined />} onClick={onClose} />
        </Tooltip>
      </div>

      {/* 可滚动内容区 */}
      <div className='flex-1 space-y-3 overflow-auto p-3'>
        {/* 服务配置：默认折叠，隐藏时仍保持挂载以便加载设置 */}
        <div className='overflow-hidden rounded-md border border-gray-200'>
          <button
            type='button'
            className='flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-gray-50'
            onClick={() => setSettingsExpanded((prev) => !prev)}
          >
            <span className='text-xs font-medium text-gray-600'>AI 服务</span>
            <span className='min-w-0 flex-1 truncate text-xs text-gray-400'>
              {settings
                ? activeProfile
                  ? `${activeProfile.name} · ${activeProfile.model}`
                  : '未配置服务'
                : '加载中…'}
            </span>
            <DownOutlined
              className={`text-[10px] text-gray-400 transition-transform ${
                settingsExpanded ? 'rotate-180' : ''
              }`}
            />
          </button>
          <div className={settingsExpanded ? 'border-t border-gray-200' : 'hidden'}>
            <LoreAISettingsPanel task='writing' onSettingsChange={setSettings} />
          </div>
        </div>

        <div>
          <div className='mb-2 flex items-center justify-between'>
            <span className='text-sm font-medium text-gray-700'>写作动作</span>
            <span className='text-xs text-gray-400'>
              {selectionLength > 0 ? `选中 ${selectionLength} 字` : '未选中，续写前文'}
            </span>
          </div>
          <Segmented
            block
            value={action}
            onChange={handleActionChange}
            options={ACTION_OPTIONS.map((item) => ({
              value: item,
              label: AI_WRITING_ACTION_LABELS[item]
            }))}
          />
          <div className='mt-1 text-xs leading-4 text-gray-400'>{ACTION_HINTS[action]}</div>
        </div>

        {/* 自定义要求仅在 custom 动作下显示 */}
        {action === 'custom' && (
          <Input.TextArea
            rows={2}
            maxLength={AI_WRITING_MAX_INSTRUCTION_LENGTH}
            showCount
            placeholder='例如：把这段改成第一人称，并增加环境描写'
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
          />
        )}

        <div className='flex items-center justify-between'>
          <span className='text-xs text-gray-400'>提示词：{activePromptName}</span>
          <Button
            type='primary'
            size='small'
            icon={<ThunderboltOutlined />}
            loading={generating}
            onClick={() => void handleGenerate()}
            disabled={!configured || generating}
          >
            {result ? '重新生成' : '开始生成'}
          </Button>
        </div>
        {!configured && (
          <div className='text-xs text-orange-500'>请先添加并保存 AI 服务配置</div>
        )}

        {/* 结果预览：可直接修改后再插入 */}
        {generating ? (
          <div className='flex flex-col items-center justify-center gap-3 rounded-md bg-gray-50 py-10'>
            <Spin />
            <div className='text-xs text-gray-400'>正在生成，请稍候…</div>
          </div>
        ) : result ? (
          <div className='space-y-1'>
            <Input.TextArea
              rows={10}
              value={result}
              onChange={(event) => setResult(event.target.value)}
            />
            <div className='text-xs text-gray-400'>可直接修改生成结果，再插入或替换。</div>
          </div>
        ) : (
          <div className='rounded-md bg-gray-50 px-3 py-6 text-center text-xs text-gray-400'>
            选择动作后点击“开始生成”，结果会显示在这里
          </div>
        )}
      </div>

      {/* 底部写回操作：应用后面板保持打开，方便连续生成 */}
      <div className='flex shrink-0 items-center justify-end gap-2 border-t border-gray-200 p-3'>
        {generatedHasSelection && (
          <Button onClick={() => handleApply('insert')} disabled={!canApply}>
            插入到光标处
          </Button>
        )}
        <Button
          type='primary'
          onClick={() => handleApply(generatedHasSelection ? 'replace' : 'insert')}
          disabled={!canApply}
        >
          {primaryLabel}
        </Button>
      </div>
    </div>
  )
}
