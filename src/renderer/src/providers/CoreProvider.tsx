import { createContext, useContext, useState, JSX, Dispatch, useReducer } from 'react'

import mitt, { Emitter } from 'mitt'
import { message, Modal, TreeDataNode } from 'antd'
import { HookAPI } from 'antd/es/modal/useModal'
import { MessageInstance } from 'antd/es/message/interface'
// 导出格式类型（与主进程导出逻辑共用）
import type { ExportFormat } from '../../../utils/novel-export'
import type { ChapterFile } from '../types/novel'

export type BusEvents = {
  'explorer:file:click': TreeDataNode
  'explorer:directory:click': TreeDataNode
  'top-toolbar:window:open': { key: string; name: string }
  'editor-activate:append': string
  'editor-activate-key:change': string
  // 顶部菜单命令：新建小说 / 关闭当前标签页 / 保存当前章节 / 导出当前小说 / 重新加载
  'menu:new-novel': void
  'menu:close-tab': void
  'menu:save': void
  'menu:export': ExportFormat
  'menu:export-picker': void
  'menu:reload': void
  // 关闭工作区：菜单触发清空标签页，确认完成后回到选择页
  'menu:close-workspace': void
  'workspace:close': void
  // 打开设定库：type 为空表示打开全部，否则定位到对应类型
  'lore:open': { type?: string }
  // 打开当前小说的关系图（由主编辑区决定目标小说）
  'relations:open-active': void
  // 插件：打开管理弹窗 / 重新扫描
  'plugins:manager:open': void
  'plugins:refresh': void
  // 小说设置保存后同步已打开的小说标签内存数据
  'novel-settings:saved': { chapterFilePath: string; data: ChapterFile }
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
