import { JSX, useEffect, useRef, useState } from 'react'
import { ModalDialog } from '../ModalDialog'
import { useCore } from '../../providers/CoreProvider'
import { usePlugins } from '../../providers/plugin-context'
import { Tools } from '../../tools'
import { PluginHost } from '../PluginHost'

export interface BottomToolbarProps {
  onUpdate: (windowCount: number) => void
}

interface ToolbarTab {
  key: string
  title: string
  content: JSX.Element
}

export const BottomToolbarComponent = (props: BottomToolbarProps): JSX.Element => {
  const { core } = useCore()
  const { enabledPlugins, openManager } = usePlugins()

  const [activeKey, setActiveKey] = useState<string>('')
  const [tabItems, setTabItems] = useState<ToolbarTab[]>([])
  const [closeTarget, setCloseTarget] = useState<string | null>(null)

  // 事件回调在挂载时注册一次，通过 ref 读取最新的插件列表
  const enabledPluginsRef = useRef(enabledPlugins)
  enabledPluginsRef.current = enabledPlugins

  const onChange = (key: string): void => {
    setActiveKey(key)
  }

  function handleCloseToolbar(key: string): void {
    setCloseTarget(key)
  }

  function handelOpenToolbar({ key, name }: { key: string; name: string }): void {
    // 先解析内置工具或已启用插件；两者使用不同的标签内容
    const plugin = enabledPluginsRef.current.find((item) => `plugin:${item.id}` === key)
    const tool = Tools.get(key)
    if (!tool && !plugin) return
    const content = plugin ? <PluginHost plugin={plugin} /> : tool
    if (!content) return

    // 判断是不是打开了
    setTabItems((prevState) => {
      const item = prevState.find((item) => item.key === key)
      if (item) {
        setActiveKey(key)
        return prevState
      }

      return [...prevState, { key, title: name, content }]
    })

    setActiveKey(key)
  }

  useEffect(() => {
    if (props.onUpdate) {
      props.onUpdate(tabItems.length)
    }
  }, [tabItems])

  useEffect(() => {
    core.bus.on('top-toolbar:window:open', handelOpenToolbar)
    return (): void => {
      core.bus.off('top-toolbar:window:open', handelOpenToolbar)
    }
  }, [])

  // 插件被禁用或移除后，关闭对应标签页
  useEffect(() => {
    const validKeys = new Set(enabledPlugins.map((plugin) => `plugin:${plugin.id}`))
    setTabItems((prevState) => {
      const next = prevState.filter(
        (item) => !String(item.key).startsWith('plugin:') || validKeys.has(String(item.key))
      )
      return next.length === prevState.length ? prevState : next
    })
  }, [enabledPlugins])

  // 当前标签被移除后，自动切换到剩余的第一个标签
  useEffect(() => {
    if (activeKey && tabItems && !tabItems.some((item) => item.key === activeKey)) {
      setActiveKey(tabItems[0]?.key ?? '')
    }
  }, [tabItems, activeKey])

  // 底部标签栏的插件入口：快速打开已启用插件或进入管理器
  return (
    <>
      <div data-testid="bottom-toolbar" className="flex h-full min-h-0 w-full flex-col">
        <div className="flex shrink-0 items-center border-b border-ai-border">
          <div role="tablist" className="tabs tabs-bordered min-w-0 flex-1 overflow-x-auto">
            {tabItems.map((item) => (
              <div
                key={item.key}
                role="presentation"
                className={`tab gap-1 px-2 ${activeKey === item.key ? 'tab-active' : ''}`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeKey === item.key}
                  className="min-w-0 max-w-48 truncate"
                  onClick={() => onChange(item.key)}
                >
                  {item.title}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs btn-square"
                  aria-label={`关闭${item.title}`}
                  title={`关闭${item.title}`}
                  onClick={() => handleCloseToolbar(item.key)}
                >
                  <span className="mdi mdi-close" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
          <details className="dropdown dropdown-end dropdown-bottom mr-2 shrink-0">
            <summary className="btn btn-ghost btn-sm list-none">
              <span className="mdi mdi-apps" aria-hidden="true" />
              插件
              <span className="mdi mdi-chevron-down text-xs" aria-hidden="true" />
            </summary>
            <ul className="menu dropdown-content z-20 mt-1 max-h-72 w-56 overflow-y-auto rounded-box border border-ai-border bg-base-100 p-1 shadow">
              {enabledPlugins.map((plugin) => (
                <li key={plugin.id}>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.currentTarget.closest('details')?.removeAttribute('open')
                      handelOpenToolbar({ key: `plugin:${plugin.id}`, name: plugin.name })
                    }}
                  >
                    {plugin.name}
                  </button>
                </li>
              ))}
              {enabledPlugins.length > 0 && (
                <li aria-hidden="true" className="my-1 border-t border-ai-border" />
              )}
              <li>
                <button
                  type="button"
                  onClick={(event) => {
                    event.currentTarget.closest('details')?.removeAttribute('open')
                    openManager()
                  }}
                >
                  插件管理…
                </button>
              </li>
            </ul>
          </details>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          {tabItems.map((item) => (
            <div key={item.key} className="h-full min-h-0" hidden={activeKey !== item.key}>
              {item.content}
            </div>
          ))}
        </div>
      </div>
      <ModalDialog
        open={closeTarget !== null}
        title="提示"
        onClose={() => setCloseTarget(null)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setCloseTarget(null)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                if (closeTarget) {
                  setTabItems((items) => items.filter((item) => item.key !== closeTarget))
                }
                setCloseTarget(null)
              }}
            >
              确定
            </button>
          </>
        }
      >
        <p>确定关闭吗？</p>
      </ModalDialog>
    </>
  )
}
