import { JSX, useState } from 'react'
import { Menu, MenuProps } from 'antd'
import { MenuItem } from '../configs/menus'
import { useCore } from '../providers/CoreProvider'

export interface TopMenuProps {
  menuItems: MenuItem[]
  onMenuClick?: (key: string) => void
  onMenuSelect?: (key: string) => void
  onMenuDeselect?: (key: string) => void
  onMenuOpen?: (key: string) => void
  onMenuClose?: (key: string) => void
  current?: string
}
export const TopMenu = (props: TopMenuProps): JSX.Element => {
  const { core } = useCore()

  const [current, setCurrent] = useState<string>(props.current ?? '')

  function getMenuItem(key: string, items: MenuItem[]): MenuItem | undefined {
    for (let i = 0; i < items.length; i++) {
      if (items[i]?.key === key) {
        return items[i]
      }
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      if (items[i]?.children) {
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        const item = getMenuItem(key, items[i]?.children)
        if (item) {
          return item
        }
      }
    }
    return undefined
  }

  const handleMenuClick: MenuProps['onClick'] = (e) => {
    setCurrent(e.key)
    if (props.onMenuClick) {
      props.onMenuClick(e.key)
    }
    const menuItem: MenuItem | undefined = getMenuItem(e.key, props.menuItems)
    if (menuItem) {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      core.bus.emit('top-toolbar:window:open', { key: e.key, name: menuItem.label })
    }
  }

  return (
    <Menu
      onClick={handleMenuClick}
      selectedKeys={[current]}
      mode="horizontal"
      items={props.menuItems}
      triggerSubMenuAction={'click'}
    />
  )
}
