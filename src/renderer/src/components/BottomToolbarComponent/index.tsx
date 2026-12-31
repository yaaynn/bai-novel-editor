import { JSX, useEffect, useRef, useState } from 'react'
import { Button, Dropdown, Modal, Tabs, TabsProps } from 'antd'
import type { MenuProps } from 'antd'
import { AppstoreOutlined, DownOutlined } from '@ant-design/icons'
import { useCore } from '../../providers/CoreProvider'
import { usePlugins } from '../../providers/plugin-context'
import { Tools } from '../../tools'
import { PluginHost } from '../PluginHost'
import { TabTitle } from './components/TabTitle'

export interface BottomToolbarProps {
  onUpdate: (windowCount: number) => void
}

export const BottomToolbarComponent = (props: BottomToolbarProps): JSX.Element => {
  const { core } = useCore()
  const { enabledPlugins, openManager } = usePlugins()

  const [activeKey, setActiveKey] = useState<string>('')
  const [tabItems, setTabItems] = useState<TabsProps['items']>()

  // 事件回调在挂载时注册一次，通过 ref 读取最新的插件列表
  const enabledPluginsRef = useRef(enabledPlugins)
  enabledPluginsRef.current = enabledPlugins

  const [modal, contextHolder] = Modal.useModal()

  const onChange = (key: string): void => {
    setActiveKey(key)
  }

  function handleCloseToolbar(key): void {
    modal.confirm({
      title: '提示',
      content: '确定关闭吗?',
      onOk: () => {
        setTabItems((prevState) => {
          const temp = prevState ?? []
          return temp.filter((item) => item.key !== key)
        })
      }
    })
  }

  function handelOpenToolbar({ key, name }): void {
    // 先解析内置工具或已启用插件；两者使用不同的标签内容
    const plugin = enabledPluginsRef.current.find((item) => `plugin:${item.id}` === key)
    const tool = Tools.get(key)
    if (!tool && !plugin) return

    // 判断是不是打开了
    setTabItems((prevState) => {
      const item = prevState?.find((item) => item.key === key)
      if (item) {
        setActiveKey(key)
        return prevState
      }

      const temp = prevState ?? []
      return temp.concat({
        key: key,
        label: <TabTitle title={name} cKey={key} onClose={handleCloseToolbar} />,
        children: plugin ? <PluginHost plugin={plugin} /> : tool
      })
    })

    setActiveKey(key)
  }

  useEffect(() => {
    if (props.onUpdate) {
      props.onUpdate(tabItems?.length ?? 0)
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
      if (!prevState) return prevState
      const next = prevState.filter(
        (item) =>
          !String(item.key).startsWith('plugin:') || validKeys.has(String(item.key))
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
  const pluginMenuItems: MenuProps['items'] = [
    ...enabledPlugins.map((plugin) => ({
      key: `plugin:${plugin.id}`,
      label: plugin.name
    })),
    ...(enabledPlugins.length > 0 ? [{ type: 'divider' as const }] : []),
    { key: 'plugins-manager', label: '插件管理…' }
  ]

  const handlePluginMenuClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'plugins-manager') {
      openManager()
      return
    }
    const plugin = enabledPlugins.find((item) => `plugin:${item.id}` === key)
    if (plugin) {
      handelOpenToolbar({ key, name: plugin.name })
    }
  }

  return (
    <>
      {contextHolder}
      <Tabs
        data-testid='bottom-toolbar'
        className={'ants-tabs-content-full w-full h-full'}
        activeKey={activeKey}
        items={tabItems}
        onChange={onChange}
        tabBarExtraContent={
          <Dropdown
            menu={{ items: pluginMenuItems, onClick: handlePluginMenuClick }}
            trigger={['click']}
          >
            <Button size='small' type='text' icon={<AppstoreOutlined />}>
              插件 <DownOutlined className='text-[10px]' />
            </Button>
          </Dropdown>
        }
      />
    </>
  )
}
