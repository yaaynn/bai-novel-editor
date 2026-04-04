import { JSX } from 'react'
import { CloseOutlined } from '@ant-design/icons'

export interface TabTitleProps {
  cKey: string
  title: string
  // 前面的图标
  beforeIcon?: JSX.Element
  // 后面的图标
  afterIcon?: JSX.Element
  onClose: (key: string) => void
}
export const TabTitle = (props: TabTitleProps): JSX.Element => {
  function doClose(): void {
    props.onClose(props.cKey)
    console.log(props)
  }

  return (
    <>
      <div className={'inline-block p-2 flex items-center hover:bg-gray-200'}>
        {props.beforeIcon ? props.beforeIcon : null}
        {props.title} <CloseOutlined className={'ml-2'} onClick={doClose} />
        {props.afterIcon ? props.afterIcon : null}
      </div>
    </>
  )
}
