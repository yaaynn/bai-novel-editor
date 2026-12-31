import { useEffect, type JSX, type MouseEvent as ReactMouseEvent } from 'react'
import { MenuItem } from '../configs/menus'
import { ThemeToggle } from './ThemeToggle'

export interface TopMenuProps {
  menuItems: MenuItem[]
  onMenuClick?: (key: string) => void
  current?: string
}

/**
 * 顶部菜单栏：DaisyUI dropdown + menu。
 * 使用 details 实现纯 CSS 展开，点击菜单项后手动收起当前下拉。
 */
export const TopMenu = (props: TopMenuProps): JSX.Element => {
  // details 下拉不会自动失焦关闭：点击菜单外部或按 Esc 时统一收起
  useEffect(() => {
    const closeAll = (): void => {
      document
        .querySelectorAll<HTMLDetailsElement>('details[name="top-menu"]')
        .forEach((item) => {
          item.open = false
        })
    }
    const handlePointerDown = (event: PointerEvent): void => {
      const target = event.target as HTMLElement | null
      if (target?.closest('.dropdown')) return
      closeAll()
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') closeAll()
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  /** 点击菜单项后关闭最近的 details 下拉 */
  const closeDropdown = (event: ReactMouseEvent<HTMLElement>): void => {
    event.currentTarget.closest('details')?.removeAttribute('open')
  }

  return (
    <div
      data-testid='top-menu'
      className='navbar h-11 min-h-11 px-3 bg-base-100/95 border-b border-base-300 select-none backdrop-blur'
      data-current={props.current ?? ''}
    >
      <div className='flex flex-1 items-center gap-1'>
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
            <details
              key={String(menu.key)}
              // 同一组 details 互斥展开，避免多个菜单同时打开
              name='top-menu'
              className='dropdown'
            >
              <summary className='btn btn-ghost btn-sm font-normal'>
                {String(menu.label)}
              </summary>
              <ul className='dropdown-content menu bg-base-100 rounded-box z-[100] mt-1 w-52 p-2 shadow-lg border border-base-300'>
                {menu.children.map((child, index) => {
                  const item = child as {
                    key?: string | number
                    label?: unknown
                    type?: 'divider'
                  }

                  // 分隔线不需要点击处理
                  if (item.type === 'divider') {
                    return (
                      <li key={`divider-${index}`}>
                        <div className='my-1 h-px bg-base-300' />
                      </li>
                    )
                  }

                  const key = String(item.key)
                  return (
                    <li key={key}>
                      <button
                        type='button'
                        onClick={(event) => {
                          closeDropdown(event)
                          // 菜单命令统一交给 App 分发（与 macOS 原生菜单走同一条逻辑）
                          props.onMenuClick?.(key)
                        }}
                      >
                        {String(item.label)}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </details>
          )
        })}
      </div>
      <div className='flex items-center gap-1'>
        <ThemeToggle />
      </div>
    </div>
  )
}
