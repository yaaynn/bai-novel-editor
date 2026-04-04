import { useEffect, useRef, JSX } from 'react'
import { ContextMenuItem, ContextMenuItemProps } from './ContextMenuItem'

export interface ContextMenuProps {
  children?: JSX.Element | JSX.Element[]
  items?: ContextMenuItemProps[]
  // 是否显示菜单
  visible: boolean
  // 菜单位置
  position: { x: number; y: number }
  // 关闭回调
  onClose: () => void
}

export const ContextMenu = (props: ContextMenuProps): JSX.Element | null => {
  const menuRef = useRef<HTMLDivElement>(null)

  // 点击外部关闭菜单
  useEffect(() => {
    if (!props.visible) return

    const handleClickOutside = (event: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        props.onClose()
      }
    }

    // 延迟添加监听，避免点击触发时立即关闭
    setTimeout(() => {
      document.addEventListener('click', handleClickOutside)
    }, 0)

    return () => {
      document.removeEventListener('click', handleClickOutside)
    }
  }, [props.visible, props.onClose])

  // ESC 键关闭菜单
  useEffect(() => {
    if (!props.visible) return

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        props.onClose()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [props.visible, props.onClose])

  if (!props.visible) return null

  // 渲染 items 数组
  function renderItems(): JSX.Element[] | undefined {
    if (props.items) {
      return props.items.map((item, index) => <ContextMenuItem key={index} {...item} />)
    }
    return undefined
  }

  return (
    <div
      ref={menuRef}
      className='fixed bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-xl py-1 min-w-[180px] z-[9999]'
      style={{
        top: props.position.y,
        left: props.position.x
      }}
    >
      {renderItems()}
      {props.children}
    </div>
  )
}
