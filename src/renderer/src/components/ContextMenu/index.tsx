import { JSX } from 'react'
import { ContextMenuItem, ContextMenuItemProps } from './ContextMenuItem'

export interface ContextMenuProps {
  children?: JSX.Element | JSX.Element[]
  className?: string
  style?: React.CSSProperties
  items?: ContextMenuItemProps[]
  top?: number
  left?: number
}
export const ContextMenu = (props: ContextMenuProps): JSX.Element => {
  function renderItems(): JSX.Element[] | undefined {
    if (props.items) {
      return props.items.map((item, index) => <ContextMenuItem key={index} {...item} />)
    }
    return void 0
  }

  return (
    <>
      <div
        className={
          'w-80 bg-white dark:bg-cyan-900 absolute border border-gray-300 pt-1 pb-1 pl-2 pr-2'
        }
        style={{ top: props.top ?? 200, left: props.left ?? 10, zIndex: 19951217 }}
      >
        {renderItems()}
        {props.children}
      </div>
    </>
  )
}
