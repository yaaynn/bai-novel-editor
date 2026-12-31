import { JSX, useEffect, useMemo, useRef } from 'react'
import { message } from './notifications'
import type { PluginDescriptor, PluginPermission } from '../../../utils/plugins'
import { getActiveEditorContent, insertIntoActiveEditor } from '../editor/active-editor'

/** 插件存储键前缀 */
const STORAGE_PREFIX = 'PLUGIN_STORAGE:'

/** 单个存储值最大长度 */
const MAX_STORAGE_VALUE = 64 * 1024

/** 单个插件存储总容量 */
const MAX_STORAGE_TOTAL = 256 * 1024

/** 插件插入文本的最大长度 */
const MAX_INSERT_LENGTH = 100 * 1024

interface PluginHostProps {
  /** 要展示的插件 */
  plugin: PluginDescriptor
}

/** 从消息参数中读取字段 */
function readParam(params: unknown, key: string): unknown {
  if (typeof params !== 'object' || params === null) return undefined
  return (params as Record<string, unknown>)[key]
}

/** 计算某个插件已占用的存储大小 */
function getStorageSize(pluginId: string): number {
  const prefix = `${STORAGE_PREFIX}${pluginId}:`
  let total = 0
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index)
    if (!key?.startsWith(prefix)) continue
    total += key.length + (localStorage.getItem(key)?.length ?? 0)
  }
  return total
}

/**
 * 插件宿主：用沙箱 iframe 加载外部插件页面，并通过 postMessage 提供受限 API。
 * iframe 不开启同源，无法访问主界面 DOM、window.api 或 Node 能力。
 */
export const PluginHost = ({ plugin }: PluginHostProps): JSX.Element => {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  // 每个插件实例独立令牌：只接受来自该 iframe 且携带令牌的消息
  const token = useMemo(
    () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`),
    [plugin.id]
  )

  useEffect(() => {
    const iframe = iframeRef.current
    if (!iframe) return

    /** 判断插件是否声明了指定权限 */
    const requirePermission = (permission: PluginPermission): void => {
      if (!plugin.permissions.includes(permission)) {
        throw new Error(`插件未声明 ${permission} 权限`)
      }
    }

    /** 执行插件请求；只允许清单声明的能力 */
    const handleRequest = async (method: string, params: unknown): Promise<unknown> => {
      switch (method) {
        case 'editor.read': {
          requirePermission('editor.read')
          const content = getActiveEditorContent()
          return {
            hasChapter: content !== null,
            content: content ?? ''
          }
        }
        case 'editor.insert': {
          requirePermission('editor.insert')
          const text = readParam(params, 'text')
          if (typeof text !== 'string' || !text) throw new Error('插入文本不能为空')
          if (text.length > MAX_INSERT_LENGTH) throw new Error('插入文本过长')
          const inserted = insertIntoActiveEditor(text)
          if (!inserted) throw new Error('请先打开一个小说章节')
          return true
        }
        case 'notify': {
          requirePermission('notify')
          const level = readParam(params, 'level')
          const text = readParam(params, 'text')
          if (typeof text !== 'string' || !text.trim()) throw new Error('提示内容不能为空')
          const safeText = text.slice(0, 500)
          if (level === 'success') message.success(safeText)
          else if (level === 'warning') message.warning(safeText)
          else if (level === 'error') message.error(safeText)
          else message.info(safeText)
          return true
        }
        case 'storage.get': {
          requirePermission('storage')
          const key = readParam(params, 'key')
          if (typeof key !== 'string' || !key || key.length > 100) {
            throw new Error('存储键不合法')
          }
          return localStorage.getItem(`${STORAGE_PREFIX}${plugin.id}:${key}`)
        }
        case 'storage.set': {
          requirePermission('storage')
          const key = readParam(params, 'key')
          const value = readParam(params, 'value')
          if (typeof key !== 'string' || !key || key.length > 100) {
            throw new Error('存储键不合法')
          }
          if (typeof value !== 'string') throw new Error('存储值必须是字符串')
          if (value.length > MAX_STORAGE_VALUE) throw new Error('单个存储值过大')

          const fullKey = `${STORAGE_PREFIX}${plugin.id}:${key}`
          const previous = localStorage.getItem(fullKey)
          const nextSize = getStorageSize(plugin.id) - (previous?.length ?? 0) + value.length
          if (nextSize > MAX_STORAGE_TOTAL) throw new Error('插件存储空间已满')
          localStorage.setItem(fullKey, value)
          return true
        }
        case 'storage.remove': {
          requirePermission('storage')
          const key = readParam(params, 'key')
          if (typeof key !== 'string' || !key || key.length > 100) {
            throw new Error('存储键不合法')
          }
          localStorage.removeItem(`${STORAGE_PREFIX}${plugin.id}:${key}`)
          return true
        }
        default:
          throw new Error(`不支持的方法：${method}`)
      }
    }

    /** 处理插件消息：校验来源窗口、令牌与参数结构 */
    const handleMessage = (event: MessageEvent): void => {
      if (event.source !== iframe.contentWindow) return
      const data: unknown = event.data
      if (typeof data !== 'object' || data === null) return

      const payload = data as Record<string, unknown>
      if (payload.type !== 'novel-plugin:request' || payload.token !== token) return
      if (typeof payload.requestId !== 'string' || typeof payload.method !== 'string') return

      const requestId = payload.requestId.slice(0, 100)
      void handleRequest(payload.method, payload.params)
        .then((result) => {
          iframe.contentWindow?.postMessage(
            {
              type: 'novel-plugin:response',
              token,
              requestId,
              ok: true,
              result
            },
            '*'
          )
        })
        .catch((error: unknown) => {
          iframe.contentWindow?.postMessage(
            {
              type: 'novel-plugin:response',
              token,
              requestId,
              ok: false,
              error: error instanceof Error ? error.message : '插件请求失败'
            },
            '*'
          )
        })
    }

    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [plugin.id, plugin.permissions, token])

  /** iframe 加载完成后下发初始化信息与令牌 */
  const handleLoad = (): void => {
    iframeRef.current?.contentWindow?.postMessage(
      {
        type: 'novel-plugin:init',
        token,
        plugin: {
          id: plugin.id,
          name: plugin.name,
          version: plugin.version,
          permissions: plugin.permissions
        }
      },
      '*'
    )
  }

  if (!plugin.entryUrl) {
    return (
      <div className='flex h-full items-center justify-center text-sm text-red-500'>
        插件入口不可用：{plugin.error ?? '未知错误'}
      </div>
    )
  }

  return (
    <div className='h-full w-full bg-white'>
      <iframe
        key={plugin.id}
        ref={iframeRef}
        src={plugin.entryUrl}
        title={plugin.name}
        // 只开放脚本，不开放同源、表单、弹窗和顶层跳转
        sandbox='allow-scripts'
        referrerPolicy='no-referrer'
        className='h-full w-full border-0'
        onLoad={handleLoad}
      />
    </div>
  )
}
