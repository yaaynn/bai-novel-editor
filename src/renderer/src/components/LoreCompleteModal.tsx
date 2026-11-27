import { useState, type JSX } from 'react'
import { Button, Checkbox, Input, Modal, Select, Spin, Tag, message } from 'antd'
import { RobotOutlined, ThunderboltOutlined } from '@ant-design/icons'
import { useLore } from '../providers/LoreProvider'
import type { LoreEntity, LoreType } from '../../../utils/lore'
import type { LoreAISettings } from '../../../utils/lore-ai'
import { normalizeLoreTerm } from '../utils/loreConflicts'
import { LoreAISettingsPanel } from './LoreAISettingsPanel'

interface LoreCompleteModalProps {
  /** 要补全的设定条目 */
  entity: LoreEntity
  /** 条目所属类型，用于提示词与展示 */
  type: LoreType
  onClose: () => void
}

/**
 * AI 补全设定：对单个条目补全别名、简介与详情。
 * 所有建议都需人工勾选确认后才会写回设定库。
 */
export const LoreCompleteModal = ({
  entity,
  type,
  onClose
}: LoreCompleteModalProps): JSX.Element => {
  const { lore, updateLore } = useLore()

  // AI 服务设置（由共用面板加载与保存）
  const [settings, setSettings] = useState<LoreAISettings | null>(null)

  // 当前补全任务的默认配置；未选择时回退第一套（与主进程一致），本地服务可以没有密钥
  const activeProfile = settings
    ? settings.profiles.find((profile) => profile.id === settings.defaults.complete) ??
      settings.profiles[0]
    : undefined
  const configured = Boolean(activeProfile)
  // 补全状态与建议内容
  const [completing, setCompleting] = useState(false)
  const [hasCompleted, setHasCompleted] = useState(false)
  const [aliases, setAliases] = useState<string[]>([])
  const [summary, setSummary] = useState('')
  const [description, setDescription] = useState('')

  // 字段应用开关：别名默认合并；简介/详情在原本为空时才默认勾选，避免误覆盖
  const [applyAliases, setApplyAliases] = useState(true)
  const [applySummary, setApplySummary] = useState(false)
  const [applyDescription, setApplyDescription] = useState(false)

  /** 调用 AI 补全当前条目 */
  const handleComplete = async (): Promise<void> => {
    if (!configured) {
      message.warning('请先在 AI 配置中添加一个服务')
      return
    }
    if (!entity.name.trim()) {
      message.warning('设定名称为空，无法补全')
      return
    }

    setCompleting(true)
    setHasCompleted(false)
    try {
      // 其它设定的名称与别名：让主进程过滤会产生提示冲突的别名建议
      const existingTerms: string[] = []
      for (const item of lore.entities) {
        if (item.id === entity.id) continue
        existingTerms.push(item.name, ...item.aliases)
      }

      const result = await window.api.completeLoreWithAI({
        name: entity.name,
        typeLabel: type.label,
        aliases: entity.aliases,
        summary: entity.summary,
        description: entity.description,
        existingTerms
      })
      if (!result.success || !result.proposal) {
        message.error(result.error || 'AI 补全失败')
        return
      }

      const proposal = result.proposal
      setAliases(proposal.aliases)
      setSummary(proposal.summary)
      setDescription(proposal.description)
      // 有内容的建议默认勾选；已有简介/详情时默认不勾选，由用户决定是否覆盖
      setApplyAliases(proposal.aliases.length > 0)
      setApplySummary(Boolean(proposal.summary) && !entity.summary.trim())
      setApplyDescription(Boolean(proposal.description) && !entity.description.trim())
      setHasCompleted(true)
    } finally {
      setCompleting(false)
    }
  }

  /** 应用勾选的补全内容 */
  const handleApply = (): void => {
    // 应用前再兜底过滤一次冲突别名，避免用户手工修改后产生重复
    const otherTerms = new Set<string>()
    for (const item of lore.entities) {
      if (item.id === entity.id) continue
      const nameKey = normalizeLoreTerm(item.name)
      if (nameKey) otherTerms.add(nameKey)
      for (const alias of item.aliases) {
        const aliasKey = normalizeLoreTerm(alias)
        if (aliasKey) otherTerms.add(aliasKey)
      }
    }

    const nameKey = normalizeLoreTerm(entity.name)
    const usedKeys = new Set<string>(otherTerms)
    if (nameKey) usedKeys.add(nameKey)
    for (const alias of entity.aliases) {
      const aliasKey = normalizeLoreTerm(alias)
      if (aliasKey) usedKeys.add(aliasKey)
    }

    const addedAliases: string[] = []
    let ignoredAliases = 0
    if (applyAliases) {
      for (const raw of aliases) {
        const alias = raw.trim()
        const aliasKey = normalizeLoreTerm(alias)
        if (!aliasKey) continue
        if (usedKeys.has(aliasKey)) {
          ignoredAliases += 1
          continue
        }
        usedKeys.add(aliasKey)
        addedAliases.push(alias)
      }
    }

    const mergedAliases = applyAliases
      ? [...entity.aliases, ...addedAliases]
      : entity.aliases
    const nextSummary =
      applySummary && summary.trim() ? summary.trim() : entity.summary
    const nextDescription =
      applyDescription && description.trim() ? description.trim() : entity.description

    // 没有任何实际变化时提示，避免用户误以为已应用
    if (
      mergedAliases.length === entity.aliases.length &&
      nextSummary === entity.summary &&
      nextDescription === entity.description
    ) {
      message.warning('没有可应用的补全内容')
      return
    }

    updateLore((prev) => ({
      ...prev,
      entities: prev.entities.map((item) =>
        item.id === entity.id
          ? {
              ...item,
              aliases: mergedAliases,
              summary: nextSummary,
              description: nextDescription,
              updatedAt: Date.now()
            }
          : item
      )
    }))

    const detail = ['已应用 AI 补全']
    if (ignoredAliases > 0) detail.push(`忽略 ${ignoredAliases} 个重复别名`)
    message.success(detail.join('，'))
    onClose()
  }

  return (
    <Modal
      open
      width={680}
      title={
        <span className='flex items-center gap-2'>
          <RobotOutlined />
          AI 补全设定
        </span>
      }
      onCancel={onClose}
      footer={[
        <Button key='cancel' onClick={onClose}>
          取消
        </Button>,
        <Button key='apply' type='primary' disabled={!hasCompleted} onClick={handleApply}>
          应用选中
        </Button>
      ]}
    >
      <div className='space-y-4'>
        {/* 当前条目信息 */}
        <div className='rounded-md bg-gray-50 px-3 py-2'>
          <div className='flex items-center gap-2'>
            <span className='text-sm font-medium text-gray-800'>{entity.name}</span>
            <Tag color={entity.color || type.color}>{type.label}</Tag>
          </div>
          <div className='mt-1 text-xs text-gray-400'>
            当前：别名 {entity.aliases.length} 个 · 简介{entity.summary ? '已填写' : '为空'} ·
            详情{entity.description ? '已填写' : '为空'}
          </div>
        </div>

        {/* 共用 AI 服务设置 */}
        <LoreAISettingsPanel task='complete' onSettingsChange={setSettings} />

        {/* 补全操作 */}
        <div className='flex items-center justify-between gap-3'>
          <div className='text-xs text-gray-400'>补全结果需人工确认后才会写入设定库</div>
          <Button
            type='primary'
            icon={<ThunderboltOutlined />}
            onClick={() => void handleComplete()}
            loading={completing}
            disabled={!configured || completing}
          >
            {hasCompleted ? '重新补全' : '开始补全'}
          </Button>
        </div>
        {!configured && (
          <div className='text-xs text-orange-500'>
            请先添加并保存 AI 服务配置
          </div>
        )}

        {/* 补全结果审核 */}
        {completing ? (
          <div className='flex flex-col items-center justify-center gap-3 py-8'>
            <Spin />
            <div className='text-xs text-gray-400'>正在补全设定，请稍候…</div>
          </div>
        ) : hasCompleted ? (
          <div className='space-y-3'>
            {/* 别名：与现有别名合并 */}
            <div className='rounded-md border border-gray-200 p-3 space-y-2'>
              <Checkbox
                checked={applyAliases}
                onChange={(event) => setApplyAliases(event.target.checked)}
              >
                合并别名（当前 {entity.aliases.length} 个）
              </Checkbox>
              <Select
                mode='tags'
                className='w-full'
                placeholder='输入后回车添加别名'
                tokenSeparators={[',', '，']}
                value={aliases}
                onChange={setAliases}
              />
              <div className='text-xs text-gray-400'>
                应用时与现有别名合并去重，不会删除现有别名。
              </div>
            </div>

            {/* 一句话简介 */}
            <div className='rounded-md border border-gray-200 p-3 space-y-2'>
              <Checkbox
                checked={applySummary}
                onChange={(event) => setApplySummary(event.target.checked)}
              >
                应用一句话简介
              </Checkbox>
              <Input.TextArea
                rows={2}
                placeholder='一句话简介'
                value={summary}
                onChange={(event) => setSummary(event.target.value)}
              />
              {entity.summary && (
                <div className='text-xs text-orange-500'>勾选后将替换现有简介</div>
              )}
            </div>

            {/* 详情 */}
            <div className='rounded-md border border-gray-200 p-3 space-y-2'>
              <Checkbox
                checked={applyDescription}
                onChange={(event) => setApplyDescription(event.target.checked)}
              >
                应用详情
              </Checkbox>
              <Input.TextArea
                rows={6}
                placeholder='详情（Markdown）'
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
              {entity.description && (
                <div className='text-xs text-orange-500'>勾选后将替换现有详情</div>
              )}
            </div>
          </div>
        ) : (
          <div className='rounded-md bg-gray-50 px-3 py-6 text-center text-xs text-gray-400'>
            配置服务后点击“开始补全”，AI 会根据现有信息补全别名、简介和详情
          </div>
        )}
      </div>
    </Modal>
  )
}
