import { JSX, useEffect, useState } from 'react'
import { Modal, Tabs, TabsProps } from 'antd'
import { useCore } from '../../providers/CoreProvider'
import { Tools } from '../../tools'
import { TabTitle } from './components/TabTitle'

export interface BottomToolbarProps {
  onUpdate: (windowCount: number) => void
}

export const BottomToolbarComponent = (props: BottomToolbarProps): JSX.Element => {
  const { core } = useCore()

  const [activeKey, setActiveKey] = useState<string>('')
  const [tabItems, setTabItems] = useState<TabsProps['items']>()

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
    if (Tools.has(key)) {
      // 判断是不是打开了
      setTabItems((prevState) => {
        const item = prevState?.find((item) => item.key === key)
        if (item) {
          setActiveKey(key)
          return prevState
        }

        const tool = Tools.get(key)

        const temp = prevState ?? []
        console.log(key)
        return temp.concat({
          key: key,
          label: <TabTitle title={name} cKey={key} onClose={handleCloseToolbar} />,
          children: tool
        })
      })

      setActiveKey(key)
    }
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

  return (
    <>
      {contextHolder}
      <Tabs
        className={'ants-tabs-content-full w-full h-full'}
        activeKey={activeKey}
        items={tabItems}
        onChange={onChange}
      />
    </>
  )
}
