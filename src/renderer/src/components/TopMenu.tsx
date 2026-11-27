import { JSX } from 'react'
import { Dropdown } from 'antd'
import type { MenuProps } from 'antd'
import { MenuItem } from '../configs/menus'

export interface TopMenuProps {
  menuItems: MenuItem[]
  onMenuClick?: (key: string) => void
  current?: string
}

/** 顶部菜单栏：使用 Dropdown 渲染各组菜单，避免 antd Menu 子菜单弹层在部分环境不渲染的问题 */
export const TopMenu = (props: TopMenuProps): JSX.Element => {

  /** 把配置中的子项转换为 Dropdown 的 items，并保留分隔线 */
  const buildDropdownItems = (children: MenuItem[]): MenuProps['items'] => {
    return children.map((child) => {
      const item = child as {
        key?: string | number
        label?: unknown
        type?: 'divider'
      }

      // 分隔线不需要点击处理
      if (item.type === 'divider') {
        return { type: 'divider' }
      }

      const key = String(item.key)

      return {
        key,
        label: item.label as string,
        onClick: (): void => {
          // 菜单命令统一交给 App 分发（与 macOS 原生菜单走同一条逻辑）
          props.onMenuClick?.(key)
        }
      }
    })
  }

  return (
    <div
      className='flex items-center gap-1 px-2 h-12 border-b border-gray-200 bg-white select-none'
      data-current={props.current ?? ''}
    >
      {props.menuItems.map((menuItem) => {
        const menu = menuItem as {
          key?: string | number
          label?: unknown
          children?: MenuItem[]
        }

        // 只有带子项的菜单才渲染下拉
        if (!menu.children || menu.children.length === 0) {
          return null
        }

        return (
          <Dropdown
            key={String(menu.key)}
            trigger={['click']}
            menu={{ items: buildDropdownItems(menu.children) }}
          >
            <div className='px-3 py-2 text-sm cursor-pointer rounded hover:bg-gray-100'>
              {String(menu.label)}
            </div>
          </Dropdown>
        )
      })}
    </div>
  )
}
