import { JSX, Key, useEffect } from 'react'
export interface ContextMenuItemProps {
  itemKey?: Key
  children?: JSX.Element | JSX.Element[]
  icon?: JSX.Element
  title?: string
  keyboard?: string
  type?: 'line' | 'item'
  onClick?: (key?: Key) => void
}

export const ContextMenuItem = (props: ContextMenuItemProps): JSX.Element => {
  function getType(): 'line' | 'item' {
    return props.type ?? 'item'
  }

  function renderLine(): JSX.Element {
    return <div className={'border-t border-gray-300 mt-1 mb-1'} />
  }

  function renderItem(): JSX.Element | JSX.Element[] | undefined {
    if (props.children) {
      return props.children
    } else {
      return (
        <div className={'flex pl-1 pr-2'}>
          <div className={'w-6 h-6 text-gray-400 pr-1 mr-1 box-border border-r border-gray-300'}>
            {props.icon}
          </div>
          <div className={'text-left flex-1'}>{props.title}</div>
          <div className={'text-right text-gray-400'}>{props.keyboard}</div>
        </div>
      )
    }
  }
  function handleClick(): void {
    props.onClick?.(props.itemKey)
  }
  function handleKeyDown(event): void {
    if (props.keyboard) {
      // 使用+将keyboard拆分为数组
      const keys = props.keyboard.split('+')
      let flag = 0

      keys.forEach((key) => {
        switch (key) {
          case 'Ctrl':
            if (event.ctrlKey) flag++
            break
          case 'Shift':
            if (event.shiftKey) flag++
            break
          case 'Alt':
            if (event.altKey) flag++
            break
          default:
            if (event.key === key) flag++
        }
      })
      if (flag === keys.length) {
        handleClick()
      }
    }
  }

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return (): void => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [])
  return (
    <div className={'hover:bg-gray-100 select-none rounded-sm mt-1 mb-1'} onClick={handleClick}>
      {getType() === 'line' ? renderLine() : renderItem()}
    </div>
  )
}
