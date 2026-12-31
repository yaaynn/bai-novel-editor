import { useEffect, useRef, useState, type JSX } from 'react'
import Icon from '@mdi/react'
import { mdiCogOutline, mdiFileDocumentOutline } from '@mdi/js'
import { message } from './notifications'
import {
  LORE_AI_TASK_LABELS,
  LORE_AI_TIER_LABELS,
  type LoreAISettings,
  type LoreAITask
} from '../../../utils/lore-ai'
import { describeProxySettings } from '../../../utils/lore-ai-proxy'
import { LoreAIProfilesModal } from './LoreAIProfilesModal'
import { LoreAIPromptsModal } from './LoreAIPromptsModal'
import { LoreAIProxyModal } from './LoreAIProxyModal'

interface LoreAISettingsPanelProps {
  /** 当前任务：章节提取与设定补全各自选择默认配置与提示词 */
  task: LoreAITask
  /** 设置加载或变更后回调；null 表示尚未加载或加载失败 */
  onSettingsChange: (settings: LoreAISettings | null) => void
}

/**
 * AI 服务设置面板：章节提取、设定补全与 AI 写作共用。
 * 只展示当前任务的默认配置，密钥状态只读取“是否已保存”，明文始终留在主进程。
 */
export const LoreAISettingsPanel = ({
  task,
  onSettingsChange
}: LoreAISettingsPanelProps): JSX.Element => {
  const [settings, setSettings] = useState<LoreAISettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [profilesOpen, setProfilesOpen] = useState(false)
  const [promptsOpen, setPromptsOpen] = useState(false)
  const [proxyOpen, setProxyOpen] = useState(false)
  const [proxySaving, setProxySaving] = useState(false)

  // 回调放入 ref，避免父组件每次渲染传入新函数时重复加载设置
  const onSettingsChangeRef = useRef(onSettingsChange)
  onSettingsChangeRef.current = onSettingsChange

  /** 用最新设置刷新界面并通知父组件 */
  const applySettings = (next: LoreAISettings): void => {
    setSettings(next)
    onSettingsChangeRef.current(next)
  }

  /** 读取设置（打开面板、保存失败或重试时调用） */
  const loadSettings = async (): Promise<void> => {
    setLoading(true)
    try {
      const loaded = await window.api.getLoreAISettings()
      applySettings(loaded)
    } catch (error) {
      console.error(error)
      message.error('读取 AI 设置失败')
      onSettingsChangeRef.current(null)
    } finally {
      setLoading(false)
    }
  }

  // 面板打开时读取一次设置
  useEffect(() => {
    void loadSettings()
  }, [])

  /** 快速开关代理：保留地址与认证信息，只切换 enabled */
  const handleProxyToggle = async (enabled: boolean): Promise<void> => {
    if (!settings) return
    setProxySaving(true)
    try {
      const result = await window.api.updateLoreAISettings({
        type: 'save-proxy',
        proxy: {
          enabled,
          mode: settings.proxy.mode,
          url: settings.proxy.url,
          username: settings.proxy.username
        }
      })
      if (!result.success || !result.settings) {
        message.error(result.error || '切换代理失败')
        return
      }
      applySettings(result.settings)
    } catch (error) {
      console.error('切换代理失败', error)
      message.error('切换代理失败')
    } finally {
      setProxySaving(false)
    }
  }

  /** 切换当前任务的默认配置并持久化 */
  const handleProfileChange = async (profileId: string): Promise<void> => {
    setSaving(true)
    try {
      const result = await window.api.updateLoreAISettings({
        type: 'set-default-profile',
        task,
        profileId
      })
      if (!result.success || !result.settings) {
        message.error(result.error || '切换默认配置失败')
        return
      }
      applySettings(result.settings)
    } catch (error) {
      console.error('切换默认配置失败', error)
      message.error('切换默认配置失败')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className='flex items-center justify-center rounded-md border border-ai-border bg-ai-surface py-4'>
        <span className='loading loading-spinner loading-sm' role='status' aria-label='正在加载 AI 设置' />
      </div>
    )
  }

  // 加载失败时提供重试入口，避免用户只能关闭弹窗
  if (!settings) {
    return (
      <div className='flex items-center justify-between rounded-md border border-ai-border bg-ai-surface px-3 py-2'>
        <span className='text-xs text-ai-danger'>AI 设置加载失败</span>
        <button type='button' className='btn btn-sm' onClick={() => void loadSettings()}>
          重试
        </button>
      </div>
    )
  }

  // 当前任务的默认配置；未选择时回退第一套配置（与主进程行为一致）
  const activeProfile =
    settings.profiles.find((profile) => profile.id === settings.defaults[task]) ??
    settings.profiles[0]
  const taskPrompt = settings.prompts[task]
  const activePromptName =
    taskPrompt.versions.find((version) => version.id === taskPrompt.defaultId)?.name ?? '内置版本'

  return (
    <div className='space-y-2 rounded-md border border-ai-border bg-ai-surface p-3'>
      <div className='flex items-center justify-between'>
        <div className='flex items-center gap-2'>
          <Icon path={mdiCogOutline} size={0.7} className='text-ai-primary' aria-hidden />
          <span className='text-sm font-medium text-ai-text-strong'>
            {LORE_AI_TASK_LABELS[task]}配置
          </span>
        </div>
        <span className='text-xs text-ai-muted'>
          {activeProfile ? (activeProfile.hasApiKey ? '密钥已保存' : '未配置密钥') : '未配置服务'}
        </span>
      </div>

      {/* 当前任务的默认配置选择 */}
      <div className='flex gap-2'>
        <select
          aria-label='默认 AI 服务'
          className='select select-sm min-w-0 flex-1'
          value={activeProfile?.id ?? ''}
          onChange={(event) => void handleProfileChange(event.target.value)}
          disabled={saving || settings.profiles.length === 0}
        >
          {!activeProfile && <option value=''>尚未添加 AI 服务</option>}
          {settings.profiles.map((profile) => (
            <option key={profile.id} value={profile.id}>{profile.name}（{profile.model}）</option>
          ))}
        </select>
        <button type='button' className='btn btn-sm' onClick={() => setProfilesOpen(true)}>
          <Icon path={mdiCogOutline} size={0.65} aria-hidden />
          管理配置
        </button>
      </div>

      {/* 当前配置摘要：地址、模型与档位 */}
      <div className='truncate text-xs text-ai-muted'>
        {activeProfile
          ? `${activeProfile.baseUrl} · ${activeProfile.model} · ${LORE_AI_TIER_LABELS[activeProfile.tier]}`
          : '添加配置后即可开始 AI 提取与补全'}
      </div>

      {/* 网络代理：开关立即生效，配置弹窗里可测试与读取系统代理 */}
      <div className='flex items-center justify-between gap-2'>
        <div className='min-w-0'>
          <div className='text-xs text-ai-text-strong'>网络代理</div>
          <div className='truncate text-xs text-ai-muted'>
            {describeProxySettings(settings.proxy)}
          </div>
        </div>
        <div className='flex shrink-0 items-center gap-2'>
          <input
            type='checkbox'
            aria-label='启用网络代理'
            className='toggle toggle-sm toggle-primary'
            checked={settings.proxy.enabled}
            disabled={proxySaving}
            onChange={(event) => void handleProxyToggle(event.target.checked)}
          />
          <button type='button' className='btn btn-sm' onClick={() => setProxyOpen(true)}>
            <Icon path={mdiCogOutline} size={0.65} aria-hidden />
            配置
          </button>
        </div>
      </div>

      <div className='flex items-center justify-between'>
        <span className='text-xs text-ai-muted'>提示词：{activePromptName}</span>
        <button
          type='button'
          className='btn btn-ghost btn-sm text-primary'
          onClick={() => setPromptsOpen(true)}
        >
          <Icon path={mdiFileDocumentOutline} size={0.65} aria-hidden />
          提示词版本
        </button>
      </div>

      <div className='text-xs leading-4 text-ai-muted'>
        {task === 'extract'
          ? '章节提取文本较长，建议选择能力较强的模型。'
          : task === 'complete'
            ? '设定补全只处理单条设定，可使用免费或经济模型。'
            : 'AI 写作按选区生成正文，建议选择表达自然、响应较快的模型。'}
        密钥使用系统安全存储加密保存在本机。
      </div>

      {/* 配置与提示词管理弹窗：变更后通过 onChanged 刷新当前面板 */}
      {profilesOpen && (
        <LoreAIProfilesModal
          open
          settings={settings}
          onClose={() => setProfilesOpen(false)}
          onChanged={applySettings}
        />
      )}
      {promptsOpen && (
        <LoreAIPromptsModal
          open
          settings={settings}
          onClose={() => setPromptsOpen(false)}
          onChanged={applySettings}
        />
      )}
      {proxyOpen && (
        <LoreAIProxyModal
          open
          proxy={settings.proxy}
          targetUrl={activeProfile?.baseUrl}
          onClose={() => setProxyOpen(false)}
          onChanged={applySettings}
        />
      )}
    </div>
  )
}
