import { JSX } from 'react'

export interface TabTitleProps {
  title: string
  update?: boolean
}

export const TabTitleComponent = (props: TabTitleProps): JSX.Element => {
  return (
    <>
      <div className={'inline-block flex justify-center items-center'}>
        <div
          className={`inline rounded-full m-2 w-2 h-2 ${props.update ? 'bg-red-500' : 'bg-green-500'}`}
        ></div>
        <span>{props.title}</span>
      </div>
    </>
  )
}
