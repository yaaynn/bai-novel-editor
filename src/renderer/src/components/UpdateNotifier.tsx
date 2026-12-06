import { useEffect } from 'react'
import { Modal, notification, Progress } from 'antd'
import type { UpdateStatus } from '../../../utils/updater'

/** 下载进度通知的固定 key，便于后续更新与关闭同一条通知 */
const PROGRESS_NOTIFICATION_KEY = 'update-download-progress'

/**
 * 在线更新提示组件（不渲染任何 DOM）。
 * 主进程通过 channels.UPDATE_STATUS 推送状态，这里统一负责：
 * - 发现新版本时询问下载（macOS 引导打开发布页）
 * - 下载中展示进度
 * - 下载完成后询问是否立即重启安装
 * - 手动检查时才提示“已是最新 / 检查失败”
 */
export function UpdateNotifier(): null {
  useEffect(() => {
    /** 根据主进程状态展示对应提示 */
    const handleStatus = (status: UpdateStatus): void => {
      switch (status.state) {
        case 'available': {
          const canAutoUpdate = status.canAutoUpdate
          Modal.confirm({
            title: '发现新版本',
            content: canAutoUpdate
              ? `新版本 v${status.version} 已发布，是否立即下载更新？`
              : `新版本 v${status.version} 已发布，当前平台请前往发布页手动下载安装。`,
            okText: canAutoUpdate ? '下载更新' : '打开发布页',
            cancelText: '稍后',
            onOk: () =>
              canAutoUpdate ? window.api.downloadUpdate() : window.api.openReleasesPage()
          })
          break
        }
        case 'downloading':
          // 使用固定 key 让进度在原通知上持续更新
          notification.open({
            key: PROGRESS_NOTIFICATION_KEY,
            message: '正在下载更新',
            description: <Progress percent={status.percent ?? 0} size="small" />,
            duration: 0
          })
          break
        case 'downloaded':
          notification.destroy(PROGRESS_NOTIFICATION_KEY)
          Modal.confirm({
            title: '更新已就绪',
            content: `新版本 v${status.version} 已下载完成，重启应用后自动安装。`,
            okText: '立即重启',
            cancelText: '稍后',
            onOk: () => window.api.installUpdate()
          })
          break
        case 'not-available':
          // 只有手动检查才提示，避免每次启动都打扰
          if (status.manual) {
            Modal.info({ title: '检查更新', content: '当前已是最新版本。' })
          }
          break
        case 'disabled':
          if (status.manual) {
            Modal.info({ title: '检查更新', content: status.message ?? '当前环境不支持在线更新。' })
          }
          break
        case 'error':
          if (status.manual) {
            Modal.error({ title: '检查更新失败', content: status.message ?? '未知错误' })
          }
          break
        default:
          break
      }
    }

    // 订阅主进程推送；组件卸载（含开发态热更新）时取消订阅
    const unsubscribe = window.api.onUpdateStatus(handleStatus)

    // 页面刷新后恢复“已下载待安装”的提示，其余状态不重复打扰
    void window.api.getUpdateStatus().then((status) => {
      if (status.state === 'downloaded') handleStatus(status)
    })

    return (): void => {
      unsubscribe()
      notification.destroy(PROGRESS_NOTIFICATION_KEY)
    }
  }, [])

  return null
}
