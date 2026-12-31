import { useEffect, useState, useSyncExternalStore, type JSX } from 'react'
import { createPortal } from 'react-dom'
import type { UpdateStatus } from '../../../utils/updater'
import { ModalDialog } from './ModalDialog'
import { getActiveDialog, subscribeDialogs } from './modal-stack'
import { message } from './notifications'

interface UpdatePrompt {
  title: string
  content: string
  confirmLabel: string
  cancelLabel?: string
  action?: () => Promise<void>
}

/** 展示主进程推送的更新状态，自动检查失败时不打扰用户。 */
export function UpdateNotifier(): JSX.Element {
  const [prompts, setPrompts] = useState<UpdatePrompt[]>([])
  const [progress, setProgress] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const activeDialog = useSyncExternalStore(subscribeDialogs, getActiveDialog, () => null)

  useEffect(() => {
    let active = true
    let receivedStatus = false
    const handleStatus = (status: UpdateStatus): void => {
      if (!active) return
      receivedStatus = true
      if (status.state === 'downloading') {
        setProgress(Math.max(0, Math.min(100, status.percent ?? 0)))
        return
      }
      if (['downloaded', 'error', 'disabled', 'not-available', 'idle'].includes(status.state)) {
        setProgress(null)
      }

      let prompt: UpdatePrompt | null = null
      switch (status.state) {
        case 'available':
          prompt = {
            title: '发现新版本',
            content: status.canAutoUpdate
              ? `新版本 v${status.version} 已发布，是否立即下载更新？`
              : `新版本 v${status.version} 已发布，当前平台请前往发布页手动下载安装。`,
            confirmLabel: status.canAutoUpdate ? '下载更新' : '打开发布页',
            cancelLabel: '稍后',
            action: status.canAutoUpdate ? window.api.downloadUpdate : window.api.openReleasesPage
          }
          break
        case 'downloaded':
          prompt = {
            title: '更新已就绪',
            content: `新版本 v${status.version} 已下载完成，重启应用后自动安装。`,
            confirmLabel: '立即重启',
            cancelLabel: '稍后',
            action: window.api.installUpdate
          }
          break
        case 'not-available':
          if (status.manual) prompt = { title: '检查更新', content: '当前已是最新版本。', confirmLabel: '确定' }
          break
        case 'disabled':
          if (status.manual) prompt = { title: '检查更新', content: status.message ?? '当前环境不支持在线更新。', confirmLabel: '确定' }
          break
        case 'error':
          if (status.manual) prompt = { title: '检查更新失败', content: status.message ?? '未知错误', confirmLabel: '确定' }
          break
        default:
          break
      }
      if (prompt) setPrompts((current) => [...current, prompt])
    }

    const unsubscribe = window.api.onUpdateStatus(handleStatus)
    void window.api.getUpdateStatus().then((status) => {
      if (!receivedStatus && status.state === 'downloaded') handleStatus(status)
    }).catch((error) => {
      console.error('读取更新状态失败', error)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const prompt = prompts[0]
  const dismiss = (): void => setPrompts((current) => current.slice(1))
  const confirm = async (): Promise<void> => {
    if (!prompt || busy) return
    if (!prompt.action) {
      dismiss()
      return
    }
    setBusy(true)
    try {
      await prompt.action()
      dismiss()
    } catch (error) {
      console.error('更新操作失败', error)
      message.error('更新操作失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  const progressNotice = progress !== null && (
    <div className='toast toast-end toast-top z-[9999]'>
      <div className='alert bg-base-100 shadow-lg'>
        <div className='min-w-52'>
          <div className='mb-2 flex items-center justify-between gap-3'>
            <span>正在下载更新</span>
            <button type='button' className='btn btn-ghost btn-xs' aria-label='关闭下载进度' onClick={() => setProgress(null)}>✕</button>
          </div>
          <progress aria-label='更新下载进度' className='progress progress-primary w-full' value={progress} max={100} />
          <div className='text-right text-xs text-base-content/60'>{progress}%</div>
        </div>
      </div>
    </div>
  )

  return (
    <>
      {activeDialog && progressNotice ? createPortal(progressNotice, activeDialog) : progressNotice}
      <ModalDialog
        open={Boolean(prompt)}
        title={prompt?.title ?? '检查更新'}
        onClose={() => {
          if (!busy) dismiss()
        }}
        footer={
          <div className='flex justify-end gap-2'>
            {prompt?.cancelLabel && <button type='button' className='btn btn-sm' disabled={busy} onClick={dismiss}>{prompt.cancelLabel}</button>}
            <button type='button' className='btn btn-primary btn-sm' disabled={busy} onClick={() => void confirm()}>
              {prompt?.confirmLabel ?? '确定'}
            </button>
          </div>
        }
      >
        {prompt?.content}
      </ModalDialog>
    </>
  )
}
