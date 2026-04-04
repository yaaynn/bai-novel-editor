import { createContext, useContext, useState, JSX, Dispatch, useReducer } from 'react'

import mitt, { Emitter } from 'mitt'
import { message, Modal, TreeDataNode } from 'antd'
import { HookAPI } from 'antd/es/modal/useModal'
import { MessageInstance } from 'antd/es/message/interface'

export type BusEvents = {
  'explorer:file:click': TreeDataNode
  'explorer:directory:click': TreeDataNode
  'top-toolbar:window:open': { key: string; name: string }
  'editor-activate:append': string
  'editor-activate-key:change': string
}
// 创建一个 Context
const CoreContext = createContext<CoreProviderType | undefined>(void 0)

// 创家一个状态接口
export interface CoreState {
  activateEditorKey?: string
}

export interface Core {
  bus: Emitter<BusEvents>
  modal: HookAPI
  message: MessageInstance
  state?: CoreState
  setState: Dispatch<Action>
}

export interface CoreProviderType {
  core: Core
  setCore: Dispatch<Core>
}

const bus = mitt<BusEvents>()

// 默认值

const initialState: CoreState = {
  activateEditorKey: undefined
}
// 定义 Action 的类型
type Action = { type: 'SET_ACTIVATE_EDITOR_KEY' | 'LOGOUT'; payload?: string }

// 定义一个 reducer 函数
const reducer = (state: CoreState, action: Action): CoreState => {
  debugger
  switch (action.type) {
    case 'SET_ACTIVATE_EDITOR_KEY':
      return {
        ...state,
        activateEditorKey: action.payload
      }
    default:
      return state
  }
}
// 创建一个 Provider组件
export const CoreProvider = ({ children }: { children: JSX.Element }): JSX.Element => {
  const [modal, modalContextHolder] = Modal.useModal()
  const [messageApi, messageContextHolder] = message.useMessage()

  const [state, setState] = useReducer(reducer, initialState)

  const [core, setCore] = useState<Core>({
    bus,
    modal,
    message: messageApi,
    state: state,
    setState: setState
  })

  return (
    <CoreContext.Provider value={{ core, setCore }}>
      {modalContextHolder}
      {messageContextHolder}
      {children}
    </CoreContext.Provider>
  )
}

export const useCore = (): CoreProviderType => {
  return useContext(CoreContext) as CoreProviderType
}
