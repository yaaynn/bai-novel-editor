import { useState, type JSX } from 'react'
import { ModalDialog } from './ModalDialog'
import { message } from './notifications'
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
  const [deleteTarget, setDeleteTarget] = useState<LoreAIProfile | null>(null)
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
      setDraft((prev) => (prev && !prev.model.trim() ? { ...prev, model: models[0] } : prev))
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
  const handleDelete = async (profileId: string): Promise<boolean> => {
    setSaving(true)
    try {
      const result = await window.api.updateLoreAISettings({
        type: 'delete-profile',
        profileId
      })
      if (!result.success || !result.settings) {
        message.error(result.error || '删除配置失败')
        return false
      }
      onChanged(result.settings)
      // 正在编辑的配置被删除时退出编辑状态
      setDraft((prev) => (prev?.id === profileId ? null : prev))
      message.success('配置已删除')
      return true
    } finally {
      setSaving(false)
    }
  }

  /** 展示某套配置被哪些任务设为默认 */
  const renderDefaultTags = (profile: LoreAIProfile): JSX.Element[] =>
    (Object.keys(LORE_AI_TASK_LABELS) as Array<keyof typeof LORE_AI_TASK_LABELS>)
      .filter((task) => settings.defaults[task] === profile.id)
      .map((task) => (
        <span key={task} className="badge badge-info badge-sm">
          {LORE_AI_TASK_LABELS[task]}默认
        </span>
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
    <ModalDialog
      open={open}
      width={760}
      title="AI 服务配置"
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
          完成
        </button>
      }
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-xs text-ai-muted">
            可添加多套服务，章节提取与设定补全可分别选择不同的默认配置。
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleCreate}
            disabled={Boolean(draft)}
          >
            <span className="mdi mdi-plus" aria-hidden="true" />
            新增配置
          </button>
        </div>

        {/* 配置列表 */}
        {settings.profiles.length === 0 ? (
          <div className="rounded-md border border-dashed border-ai-border py-8 text-center text-sm text-ai-muted">
            还没有配置，点击“新增配置”开始
          </div>
        ) : (
          <div className="space-y-2">
            {settings.profiles.map((profile) => (
              <div
                key={profile.id}
                className="flex items-center justify-between rounded-md border border-ai-border bg-ai-surface px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-medium text-ai-text-strong">{profile.name}</span>
                    <span className="badge badge-ghost badge-sm">
                      {LORE_AI_TIER_LABELS[profile.tier]}
                    </span>
                    {renderDefaultTags(profile)}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-ai-muted">
                    {profile.baseUrl} · {profile.model}
                    {profile.enabledModels.length > 0
                      ? ` · 额外启用 ${profile.enabledModels.length} 个模型`
                      : ''}{' '}
                    · {profile.hasApiKey ? '密钥已保存' : '未保存密钥'}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => handleEdit(profile)}
                    disabled={Boolean(draft)}
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm text-error"
                    onClick={() => setDeleteTarget(profile)}
                    disabled={Boolean(draft) || saving}
                  >
                    删除
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 编辑区域：选择预设后自动填充，仍可手动修改 */}
        {draft && (
          <div className="flex flex-col gap-3 rounded-md border border-ai-border bg-ai-surface-muted p-3">
            <div className="text-sm font-medium text-ai-text-strong">
              {draft.id ? '编辑配置' : '新增配置'}
            </div>

            <select
              className="select select-sm w-full"
              aria-label="服务预设"
              value={draft.presetId ?? 'custom'}
              onChange={(event) => handlePresetChange(event.target.value)}
            >
              {LORE_AI_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}
                </option>
              ))}
            </select>
            {activePreset && (
              <div className="text-xs text-ai-muted">
                {activePreset.description}
                {activePreset.requiresApiKey ? ' · 通常需要 API Key' : ' · 无需 API Key'}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <input
                className="input input-sm w-full"
                aria-label="配置名称"
                placeholder="配置名称，例如 DeepSeek"
                value={draft.name}
                onChange={(event) =>
                  setDraft((prev) => (prev ? { ...prev, name: event.target.value } : prev))
                }
              />
              <select
                className="select select-sm w-full"
                aria-label="服务档位"
                value={draft.tier}
                onChange={(event) =>
                  setDraft((prev) =>
                    prev ? { ...prev, tier: event.target.value as LoreAIProfileTier } : prev
                  )
                }
              >
                {(Object.keys(LORE_AI_TIER_LABELS) as LoreAIProfileTier[]).map((tier) => (
                  <option key={tier} value={tier}>
                    {LORE_AI_TIER_LABELS[tier]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                className="input input-sm w-full"
                aria-label="Base URL"
                placeholder="Base URL，例如 https://api.deepseek.com/v1"
                value={draft.baseUrl}
                onChange={(event) =>
                  setDraft((prev) => (prev ? { ...prev, baseUrl: event.target.value } : prev))
                }
              />
              <input
                className="input input-sm w-full"
                aria-label="默认模型"
                list="lore-ai-scanned-models"
                placeholder="模型，例如 deepseek-chat / qwen2.5:7b"
                value={draft.model}
                onChange={(event) =>
                  setDraft((prev) => (prev ? { ...prev, model: event.target.value } : prev))
                }
              />
              <datalist id="lore-ai-scanned-models">
                {scannedModels.map((model) => (
                  <option key={model} value={model} />
                ))}
              </datalist>
            </div>

            <input
              type="password"
              className="input input-sm w-full"
              aria-label="API Key"
              placeholder={
                editingProfile?.hasApiKey ? '已保存密钥，留空保持不变' : 'API Key（本地服务可留空）'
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
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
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
                />
                清除已保存的密钥
              </label>
            )}

            {/* 模型扫描：可直接设为默认模型，勾选后可在写作面板的模型下拉中切换 */}
            <div className="space-y-2 rounded-md border border-ai-border bg-ai-surface p-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-ai-text-strong">可用模型</div>
                  <div className="text-xs text-ai-muted">
                    扫描后可直接设为默认模型，勾选表示可在写作面板中切换
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void handleScanModels()}
                  disabled={saving}
                >
                  {scanning && <span className="loading loading-spinner loading-xs" />}
                  扫描模型
                </button>
              </div>

              {scannedModels.length === 0 ? (
                <div className="text-xs text-ai-muted">
                  点击“扫描模型”获取该服务提供的模型列表。
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs text-ai-muted">
                    <span>
                      已启用 {enabledModelCount} / {scannedOptions.length}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() =>
                          setDraft((prev) =>
                            prev ? { ...prev, enabledModels: scannedOptions } : prev
                          )
                        }
                      >
                        全选
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() =>
                          setDraft((prev) => (prev ? { ...prev, enabledModels: [] } : prev))
                        }
                      >
                        清空
                      </button>
                    </div>
                  </div>
                  <div className="max-h-40 overflow-auto rounded border border-ai-border bg-ai-surface p-2">
                    <div className="flex flex-col gap-1">
                      {scannedOptions.map((model) => {
                        // 当前模型由上方模型输入框决定，这里只负责额外启用
                        const isCurrent = model === draft.model.trim()
                        return (
                          <div key={model} className="flex items-center justify-between gap-2">
                            <label className="flex min-w-0 cursor-pointer items-center gap-2 text-sm">
                              <input
                                type="checkbox"
                                className="checkbox checkbox-xs"
                                checked={draft.enabledModels.includes(model)}
                                aria-label={`${model}${isCurrent ? '（当前模型）' : ''}`}
                                onChange={(event) =>
                                  setDraft((prev) => {
                                    if (!prev) return prev
                                    const enabledModels = event.target.checked
                                      ? [...prev.enabledModels, model]
                                      : prev.enabledModels.filter((item) => item !== model)
                                    return { ...prev, enabledModels }
                                  })
                                }
                              />
                              <span className="truncate">
                                {model}
                                {isCurrent ? '（当前模型）' : ''}
                              </span>
                            </label>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs shrink-0 px-1"
                              disabled={isCurrent}
                              onClick={() => setDraft((prev) => (prev ? { ...prev, model } : prev))}
                            >
                              设为默认
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="text-xs text-ai-muted">
              密钥使用系统安全存储加密保存在本机，只留在主进程，不会写进小说工作区。
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setDraft(null)}
                disabled={saving}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleSave()}
                disabled={saving}
              >
                {saving && <span className="loading loading-spinner loading-xs" />}
                保存配置
              </button>
            </div>
          </div>
        )}
      </div>
      <ModalDialog
        open={deleteTarget !== null}
        title="删除配置"
        onClose={() => setDeleteTarget(null)}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-sm" onClick={() => setDeleteTarget(null)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-error btn-sm"
              disabled={saving}
              onClick={async () => {
                if (deleteTarget && (await handleDelete(deleteTarget.id))) setDeleteTarget(null)
              }}
            >
              删除
            </button>
          </div>
        }
      >
        <p>删除这套配置？任务默认配置会自动切换到其它配置。</p>
      </ModalDialog>
    </ModalDialog>
  )
}
