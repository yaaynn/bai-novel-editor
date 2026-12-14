import { useState, type JSX } from 'react'
import { AutoComplete, Button, Checkbox, Empty, Flex, Input, Modal, Popconfirm, Select, Tag, message } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import {
  LORE_AI_TASK_LABELS,
  LORE_AI_TIER_LABELS,
  type LoreAIProfile,
  type LoreAIProfileTier,
  type LoreAISettings
} from '../../../utils/lore-ai'
import { LORE_AI_PRESETS, findLoreAIPreset } from '../../../utils/lore-ai-presets'

interface LoreAIProfilesModalProps {
  open: boolean
  /** 当前设置：来自设置面板，保存后会通过 onChanged 回传最新版本 */
  settings: LoreAISettings
  onClose: () => void
  /** 设置变更后回传最新设置 */
  onChanged: (settings: LoreAISettings) => void
}

/** 编辑中的配置草稿 */
interface ProfileDraft {
  /** 为空表示新增 */
  id?: string
  name: string
  presetId?: string
  baseUrl: string
  model: string
  tier: LoreAIProfileTier
  /** 新输入的密钥，留空表示保持原密钥 */
  apiKey: string
  /** 清除已保存的密钥 */
  clearApiKey: boolean
  /** 扫描后额外启用的模型 */
  enabledModels: string[]
}

/** 新建配置时的空草稿 */
const EMPTY_DRAFT: ProfileDraft = {
  name: '',
  baseUrl: '',
  model: '',
  tier: 'economy',
  apiKey: '',
  clearApiKey: false,
  enabledModels: []
}

/** 把已有配置转换为编辑草稿 */
function toDraft(profile: LoreAIProfile): ProfileDraft {
  return {
    id: profile.id,
    name: profile.name,
    presetId: profile.presetId,
    baseUrl: profile.baseUrl,
    model: profile.model,
    tier: profile.tier,
    apiKey: '',
    clearApiKey: false,
    enabledModels: [...profile.enabledModels]
  }
}

/**
 * AI 服务配置管理：新增、编辑、删除多套配置。
 * 每套配置对应一个 OpenAI 兼容服务，任务默认配置在设置面板中选择。
 */
export const LoreAIProfilesModal = ({
  open,
  settings,
  onClose,
  onChanged
}: LoreAIProfilesModalProps): JSX.Element => {
  // 当前编辑的草稿；null 表示未处于编辑状态
  const [draft, setDraft] = useState<ProfileDraft | null>(null)
  const [saving, setSaving] = useState(false)
  // 扫描状态与结果：只在本次编辑会话内有效，保存后写入 enabledModels
  const [scanning, setScanning] = useState(false)
  const [scannedModels, setScannedModels] = useState<string[]>([])

  /** 开始新增配置 */
  const handleCreate = (): void => {
    setScannedModels([])
    setDraft({ ...EMPTY_DRAFT, enabledModels: [] })
  }

  /** 开始编辑已有配置 */
  const handleEdit = (profile: LoreAIProfile): void => {
    setScannedModels([])
    setDraft(toDraft(profile))
  }

  /** 应用预设：自动填充名称、地址、模型与档位 */
  const handlePresetChange = (presetId: string): void => {
    const preset = findLoreAIPreset(presetId)
    setDraft((prev) => {
      if (!prev || !preset) return prev
      // “自定义”预设保留用户已填写的内容，只记录来源
      if (preset.id === 'custom') {
        return { ...prev, presetId: preset.id }
      }
      return {
        ...prev,
        presetId: preset.id,
        name: preset.name,
        baseUrl: preset.baseUrl,
        model: preset.model,
        tier: preset.tier,
        // 切换预设后旧的启用模型不再适用
        enabledModels: []
      }
    })
    // 扫描结果同样失效，避免误勾选其它服务的模型
    setScannedModels([])
  }

  /** 扫描提供商提供的模型列表；表单新密钥优先，否则使用已保存密钥 */
  const handleScanModels = async (): Promise<void> => {
    if (!draft) return
    if (!draft.baseUrl.trim()) {
      message.warning('请先填写 Base URL')
      return
    }

    setScanning(true)
    try {
      const result = await window.api.listAIModels({
        profileId: draft.id,
        baseUrl: draft.baseUrl,
        apiKey: draft.apiKey.trim() || undefined
      })
      if (!result.success) {
        message.error(result.error || '扫描模型失败')
        return
      }
      const models = result.models ?? []
      setScannedModels(models)
      if (models.length === 0) {
        message.warning('服务没有返回可用模型')
        return
      }
      // 扫描成功后自动补全默认模型：避免用户扫描完仍要手动输入
      setDraft((prev) =>
        prev && !prev.model.trim() ? { ...prev, model: models[0] } : prev
      )
      message.success(`扫描到 ${models.length} 个模型`)
    } finally {
      setScanning(false)
    }
  }

  /** 保存当前草稿（新增或更新） */
  const handleSave = async (): Promise<void> => {
    if (!draft) return
    if (!draft.name.trim()) {
      message.warning('请填写配置名称')
      return
    }
    if (!draft.baseUrl.trim() || !draft.model.trim()) {
      message.warning('请填写 Base URL 和模型名称')
      return
    }

    setSaving(true)
    try {
      const result = await window.api.updateLoreAISettings({
        type: 'save-profile',
        profile: {
          id: draft.id,
          name: draft.name,
          baseUrl: draft.baseUrl,
          model: draft.model,
          presetId: draft.presetId,
          tier: draft.tier,
          apiKey: draft.apiKey.trim() || undefined,
          clearApiKey: draft.clearApiKey,
          enabledModels: draft.enabledModels
        }
      })
      if (!result.success || !result.settings) {
        message.error(result.error || '保存配置失败')
        return
      }
      onChanged(result.settings)
      setDraft(null)
      message.success(draft.id ? '配置已更新' : '配置已添加')
    } finally {
      setSaving(false)
    }
  }

  /** 删除配置：主进程会把任务默认值回退到其它配置 */
  const handleDelete = async (profileId: string): Promise<void> => {
    setSaving(true)
    try {
      const result = await window.api.updateLoreAISettings({
        type: 'delete-profile',
        profileId
      })
      if (!result.success || !result.settings) {
        message.error(result.error || '删除配置失败')
        return
      }
      onChanged(result.settings)
      // 正在编辑的配置被删除时退出编辑状态
      setDraft((prev) => (prev?.id === profileId ? null : prev))
      message.success('配置已删除')
    } finally {
      setSaving(false)
    }
  }

  /** 展示某套配置被哪些任务设为默认 */
  const renderDefaultTags = (profile: LoreAIProfile): JSX.Element[] =>
    (Object.keys(LORE_AI_TASK_LABELS) as Array<keyof typeof LORE_AI_TASK_LABELS>)
      .filter((task) => settings.defaults[task] === profile.id)
      .map((task) => (
        <Tag key={task} color='blue'>
          {LORE_AI_TASK_LABELS[task]}默认
        </Tag>
      ))

  const activePreset = findLoreAIPreset(draft?.presetId)
  const editingProfile = draft?.id
    ? settings.profiles.find((profile) => profile.id === draft.id)
    : undefined

  // 扫描结果与当前模型合并：配置自身的模型始终可以勾选/使用
  const scannedOptions = draft
    ? Array.from(new Set([draft.model.trim(), ...scannedModels].filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      )
    : []
  const enabledModelCount = draft
    ? draft.enabledModels.filter((model) => scannedOptions.includes(model)).length
    : 0

  return (
    <Modal
      open={open}
      width={760}
      title='AI 服务配置'
      onCancel={onClose}
      footer={
        <Button type='primary' onClick={onClose}>
          完成
        </Button>
      }
    >
      <div className='space-y-3'>
        <div className='flex items-center justify-between'>
          <div className='text-xs text-ai-muted'>
            可添加多套服务，章节提取与设定补全可分别选择不同的默认配置。
          </div>
          <Button size='small' icon={<PlusOutlined />} onClick={handleCreate} disabled={Boolean(draft)}>
            新增配置
          </Button>
        </div>

        {/* 配置列表 */}
        {settings.profiles.length === 0 ? (
          <Empty description='还没有配置，点击“新增配置”开始' image={Empty.PRESENTED_IMAGE_SIMPLE} />
        ) : (
          <div className='space-y-2'>
            {settings.profiles.map((profile) => (
              <div
                key={profile.id}
                className='flex items-center justify-between rounded-md border border-ai-border bg-ai-surface px-3 py-2'
              >
                <div className='min-w-0'>
                  <div className='flex flex-wrap items-center gap-1.5'>
                    <span className='text-sm font-medium text-ai-text-strong'>{profile.name}</span>
                    <Tag>{LORE_AI_TIER_LABELS[profile.tier]}</Tag>
                    {renderDefaultTags(profile)}
                  </div>
                  <div className='mt-0.5 truncate text-xs text-ai-muted'>
                    {profile.baseUrl} · {profile.model}
                    {profile.enabledModels.length > 0
                      ? ` · 额外启用 ${profile.enabledModels.length} 个模型`
                      : ''}{' '}
                    · {profile.hasApiKey ? '密钥已保存' : '未保存密钥'}
                  </div>
                </div>
                <div className='flex shrink-0 items-center gap-1'>
                  <Button size='small' type='text' onClick={() => handleEdit(profile)} disabled={Boolean(draft)}>
                    编辑
                  </Button>
                  <Popconfirm
                    title='删除这套配置？'
                    description='任务默认配置会自动切换到其它配置'
                    okText='删除'
                    cancelText='取消'
                    onConfirm={() => void handleDelete(profile.id)}
                  >
                    <Button size='small' type='text' danger disabled={Boolean(draft)}>
                      删除
                    </Button>
                  </Popconfirm>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 编辑区域：选择预设后自动填充，仍可手动修改 */}
        {draft && (
          // 使用 antd Flex 统一控制预设、字段和按钮之间的间距
          <Flex vertical gap={12} className='rounded-md border border-ai-border bg-ai-surface-muted p-3'>
            <div className='text-sm font-medium text-ai-text-strong'>
              {draft.id ? '编辑配置' : '新增配置'}
            </div>

            <Select
              className='w-full'
              value={draft.presetId ?? 'custom'}
              onChange={handlePresetChange}
              options={LORE_AI_PRESETS.map((preset) => ({
                value: preset.id,
                label: preset.name
              }))}
            />
            {activePreset && (
              <div className='text-xs text-ai-muted'>
                {activePreset.description}
                {activePreset.requiresApiKey ? ' · 通常需要 API Key' : ' · 无需 API Key'}
              </div>
            )}

            <div className='grid grid-cols-2 gap-2'>
              <Input
                placeholder='配置名称，例如 DeepSeek'
                value={draft.name}
                onChange={(event) =>
                  setDraft((prev) => (prev ? { ...prev, name: event.target.value } : prev))
                }
              />
              <Select
                value={draft.tier}
                onChange={(tier: LoreAIProfileTier) =>
                  setDraft((prev) => (prev ? { ...prev, tier } : prev))
                }
                options={(Object.keys(LORE_AI_TIER_LABELS) as LoreAIProfileTier[]).map((tier) => ({
                  value: tier,
                  label: LORE_AI_TIER_LABELS[tier]
                }))}
              />
            </div>

            <div className='grid grid-cols-2 gap-2'>
              <Input
                placeholder='Base URL，例如 https://api.deepseek.com/v1'
                value={draft.baseUrl}
                onChange={(event) =>
                  setDraft((prev) => (prev ? { ...prev, baseUrl: event.target.value } : prev))
                }
              />
              <AutoComplete
                className='w-full'
                placeholder='模型，例如 deepseek-chat / qwen2.5:7b'
                value={draft.model}
                onChange={(value: string) =>
                  setDraft((prev) => (prev ? { ...prev, model: value } : prev))
                }
                options={scannedModels.map((model) => ({ value: model, label: model }))}
                filterOption={(inputValue, option) =>
                  String(option?.value ?? '')
                    .toLowerCase()
                    .includes(inputValue.toLowerCase())
                }
              />
            </div>

            <Input.Password
              placeholder={
                editingProfile?.hasApiKey
                  ? '已保存密钥，留空保持不变'
                  : 'API Key（本地服务可留空）'
              }
              value={draft.apiKey}
              onChange={(event) =>
                setDraft((prev) =>
                  prev
                    ? {
                        ...prev,
                        apiKey: event.target.value,
                        // 输入新密钥时自动取消“清除密钥”，避免两者同时生效
                        clearApiKey: event.target.value ? false : prev.clearApiKey
                      }
                    : prev
                )
              }
            />

            {editingProfile?.hasApiKey && (
              <Checkbox
                checked={draft.clearApiKey}
                onChange={(event) =>
                  setDraft((prev) =>
                    prev
                      ? {
                          ...prev,
                          clearApiKey: event.target.checked,
                          // 勾选清除时清空新密钥输入，保持操作语义明确
                          apiKey: event.target.checked ? '' : prev.apiKey
                        }
                      : prev
                  )
                }
              >
                清除已保存的密钥
              </Checkbox>
            )}

            {/* 模型扫描：可直接设为默认模型，勾选后可在写作面板的模型下拉中切换 */}
            <div className='space-y-2 rounded-md border border-ai-border bg-ai-surface p-2'>
              <div className='flex items-center justify-between gap-2'>
                <div className='min-w-0'>
                  <div className='text-xs font-medium text-ai-text-strong'>可用模型</div>
                  <div className='text-xs text-ai-muted'>
                    扫描后可直接设为默认模型，勾选表示可在写作面板中切换
                  </div>
                </div>
                <Button
                  size='small'
                  onClick={() => void handleScanModels()}
                  loading={scanning}
                  disabled={saving}
                >
                  扫描模型
                </Button>
              </div>

              {scannedModels.length === 0 ? (
                <div className='text-xs text-ai-muted'>
                  点击“扫描模型”获取该服务提供的模型列表。
                </div>
              ) : (
                <>
                  <div className='flex items-center justify-between text-xs text-ai-muted'>
                    <span>
                      已启用 {enabledModelCount} / {scannedOptions.length}
                    </span>
                    <div className='flex items-center gap-1'>
                      <Button
                        size='small'
                        type='link'
                        onClick={() =>
                          setDraft((prev) =>
                            prev ? { ...prev, enabledModels: scannedOptions } : prev
                          )
                        }
                      >
                        全选
                      </Button>
                      <Button
                        size='small'
                        type='link'
                        onClick={() =>
                          setDraft((prev) => (prev ? { ...prev, enabledModels: [] } : prev))
                        }
                      >
                        清空
                      </Button>
                    </div>
                  </div>
                  <div className='max-h-40 overflow-auto rounded border border-ai-border bg-white p-2'>
                    <Checkbox.Group
                      className='flex flex-col gap-1'
                      value={draft.enabledModels}
                      onChange={(values) =>
                        setDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                enabledModels: values.filter(
                                  (value): value is string => typeof value === 'string'
                                )
                              }
                            : prev
                        )
                      }
                    >
                      {scannedOptions.map((model) => {
                        // 当前模型由上方模型输入框决定，这里只负责额外启用
                        const isCurrent = model === draft.model.trim()
                        return (
                          <div key={model} className='flex items-center justify-between gap-2'>
                            <Checkbox value={model}>
                              {model}
                              {isCurrent ? '（当前模型）' : ''}
                            </Checkbox>
                            <Button
                              size='small'
                              type='link'
                              className='shrink-0 px-1'
                              disabled={isCurrent}
                              onClick={() =>
                                setDraft((prev) => (prev ? { ...prev, model } : prev))
                              }
                            >
                              设为默认
                            </Button>
                          </div>
                        )
                      })}
                    </Checkbox.Group>
                  </div>
                </>
              )}
            </div>

            <div className='text-xs text-ai-muted'>
              密钥使用系统安全存储加密保存在本机，只留在主进程，不会写进小说工作区。
            </div>

            <div className='flex justify-end gap-2'>
              <Button onClick={() => setDraft(null)} disabled={saving}>
                取消
              </Button>
              <Button type='primary' onClick={() => void handleSave()} loading={saving}>
                保存配置
              </Button>
            </div>
          </Flex>
        )}
      </div>
    </Modal>
  )
}
