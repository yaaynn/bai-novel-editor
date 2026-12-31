import { useEffect, useState, type JSX } from 'react'
import { ModalDialog } from './ModalDialog'
import { message } from './notifications'
import type { LoreAIProxyMode, LoreAIProxySettings, LoreAISettings } from '../../../utils/lore-ai'

interface LoreAIProxyModalProps {
  open: boolean
  /** 当前代理设置；enabled 由设置面板的开关控制 */
  proxy: LoreAIProxySettings
  /** 读取系统代理时使用的目标地址，通常取当前 AI 服务的 Base URL */
  targetUrl?: string
  onClose: () => void
  /** 保存成功后回传最新设置 */
  onChanged: (settings: LoreAISettings) => void
}

/** 测试结果提示 */
interface ProxyTestInfo {
  success: boolean
  text: string
}

/**
 * AI 网络代理配置弹窗。
 * 「读取系统代理」只填充表单，不写设置；点保存后才持久化并生效。
 */
export const LoreAIProxyModal = ({
  open,
  proxy,
  targetUrl,
  onClose,
  onChanged
}: LoreAIProxyModalProps): JSX.Element => {
  const [mode, setMode] = useState<LoreAIProxyMode>(proxy.mode)
  const [url, setUrl] = useState(proxy.url)
  const [username, setUsername] = useState(proxy.username)
  // 密码不回显：留空表示保持已保存的密码
  const [password, setPassword] = useState('')
  const [clearPassword, setClearPassword] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [readingSystem, setReadingSystem] = useState(false)
  const [testInfo, setTestInfo] = useState<ProxyTestInfo | null>(null)

  // 每次打开时用最新设置重置草稿，避免上一次未保存的内容串场
  useEffect(() => {
    if (!open) return
    setMode(proxy.mode)
    setUrl(proxy.url)
    setUsername(proxy.username)
    setPassword('')
    setClearPassword(false)
    setTestInfo(null)
  }, [open, proxy])

  /** 读取系统代理到表单，不保存 */
  const handleReadSystemProxy = async (): Promise<void> => {
    setReadingSystem(true)
    try {
      const result = await window.api.resolveSystemProxy(targetUrl)
      if (!result.success) {
        message.error(result.error || '读取系统代理失败')
        return
      }
      if (!result.proxyUrl) {
        message.info('系统当前没有配置代理')
        return
      }
      setMode('custom')
      setUrl(result.proxyUrl)
      setTestInfo(null)
      message.success('已读取系统代理，点击保存后生效')
    } finally {
      setReadingSystem(false)
    }
  }

  /** 测试当前表单里的代理，不要求先保存 */
  const handleTest = async (): Promise<void> => {
    if (mode === 'custom' && !url.trim()) {
      message.warning('请先填写代理地址')
      return
    }

    setTesting(true)
    setTestInfo(null)
    try {
      const result = await window.api.testLoreAIProxy({
        proxy: {
          enabled: true,
          mode,
          url: url.trim(),
          username: username.trim(),
          password: password.trim() || undefined,
          clearPassword
        },
        targetUrl
      })
      if (result.success) {
        const status = result.status ? `HTTP ${result.status}` : '连接成功'
        const latency = result.latencyMs !== undefined ? `，${result.latencyMs} ms` : ''
        setTestInfo({ success: true, text: `${status}${latency}` })
      } else {
        setTestInfo({ success: false, text: result.error || '代理连接失败' })
      }
    } finally {
      setTesting(false)
    }
  }

  /** 保存代理配置并立即生效 */
  const handleSave = async (): Promise<void> => {
    if (mode === 'custom' && !url.trim()) {
      message.warning('请填写代理地址')
      return
    }

    setSaving(true)
    try {
      const result = await window.api.updateLoreAISettings({
        type: 'save-proxy',
        proxy: {
          enabled: proxy.enabled,
          mode,
          url: url.trim(),
          username: username.trim(),
          password: password.trim() || undefined,
          clearPassword
        }
      })
      if (!result.success || !result.settings) {
        message.error(result.error || '保存代理设置失败')
        return
      }
      onChanged(result.settings)
      message.success('代理设置已保存')
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalDialog
      title="网络代理"
      open={open}
      width={520}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-sm" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving && <span className="loading loading-spinner loading-xs" />}
            保存
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <div className="mb-1 text-xs text-ai-muted">代理模式</div>
          <div className="join">
            {(
              [
                ['system', '跟随系统'],
                ['custom', '自定义']
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="btn btn-sm join-item">
                <input
                  type="radio"
                  className="radio radio-xs"
                  name="proxy-mode"
                  aria-label={label}
                  checked={mode === value}
                  onChange={() => {
                    setMode(value as LoreAIProxyMode)
                    setTestInfo(null)
                  }}
                />
                {label}
              </label>
            ))}
          </div>
          <div className="mt-1 text-xs text-ai-muted">
            {mode === 'system'
              ? '使用操作系统当前的网络代理设置。'
              : '手动填写 HTTP、HTTPS 或 SOCKS5 代理地址。'}
          </div>
        </div>

        {mode === 'custom' && (
          <>
            <div>
              <label className="block">
                <span className="mb-1 block text-xs text-ai-muted">代理地址</span>
                <input
                  type="text"
                  className="input input-sm w-full"
                  aria-label="代理地址"
                  value={url}
                  onChange={(event) => {
                    setUrl(event.target.value)
                    setTestInfo(null)
                  }}
                  placeholder="http://127.0.0.1:7890 或 socks5://127.0.0.1:7891"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs text-ai-muted">用户名（可选）</span>
                <input
                  type="text"
                  className="input input-sm w-full"
                  aria-label="用户名（可选）"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="代理认证用户名"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-ai-muted">密码（可选）</span>
                <input
                  type="password"
                  className="input input-sm w-full"
                  aria-label="密码（可选）"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={proxy.hasPassword ? '已保存，留空保持不变' : '代理认证密码'}
                />
              </label>
            </div>
            {proxy.hasPassword && (
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  checked={clearPassword}
                  onChange={(event) => {
                    setClearPassword(event.target.checked)
                    setTestInfo(null)
                  }}
                />
                清除已保存的代理密码
              </label>
            )}
          </>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn btn-sm"
            disabled={readingSystem}
            onClick={() => void handleReadSystemProxy()}
          >
            {readingSystem && <span className="loading loading-spinner loading-xs" />}
            读取系统代理
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={testing}
            onClick={() => void handleTest()}
          >
            {testing && <span className="loading loading-spinner loading-xs" />}
            测试连接
          </button>
        </div>

        {testInfo && (
          <div
            role="status"
            className={`alert ${testInfo.success ? 'alert-success' : 'alert-error'}`}
          >
            <div>
              <div className="font-medium">
                {testInfo.success ? '代理连接成功' : '代理连接失败'}
              </div>
              <div>{testInfo.text}</div>
            </div>
          </div>
        )}

        <div className="text-xs leading-5 text-ai-muted">
          代理只作用于 AI
          请求，不影响插件、文件读写和在线更新。读取系统代理只填充表单，不会自动保存。
        </div>
      </div>
    </ModalDialog>
  )
}
