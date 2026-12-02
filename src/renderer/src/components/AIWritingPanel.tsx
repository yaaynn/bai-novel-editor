import { useEffect, useRef, useState, type JSX } from 'react'
import { Button, Select, Tooltip, message } from 'antd'
import {
  CloseOutlined,
  CopyOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
  SettingOutlined
} from '@ant-design/icons'
import type { EditorBridge } from '../editor/editor-bridge'
import type { LoreAISettings } from '../../../utils/lore-ai'
import {
  AI_WRITING_MODE_LABELS,
  AI_WRITING_SELECTION_MODES,
  type AIWritingMode
} from '../../../utils/ai-writing'
import { LocalStorageKeys } from '../utils/LocalStorageKeys'
import { AIWritingComposer } from './AIWritingComposer'
import { LoreAISettingsPanel } from './LoreAISettingsPanel'

interface AIWritingPanelProps {
  /** 编辑器桥接：负责读取选区与写回结果 */
  bridge: EditorBridge
  /** 当前章节标题，帮助模型理解场景 */
  chapterTitle: string
  /** 关闭右侧面板 */
  onClose: () => void
}

/** 面板内的一条聊天消息 */
interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  /** 展示内容：用户消息显示输入文本或“留空续写”说明 */
  content: string
  status: 'done' | 'streaming' | 'error' | 'stopped'
  /** 用户消息实际发送的提示词；空字符串表示留空续写 */
  prompt?: string
  /** 助手消息生成时是否存在选区，决定是否展示“替换选区” */
  hasSelection?: boolean
  /** 生成失败的原因 */
  error?: string
}

/** 生成消息与请求的唯一 id */
function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

/**
 * AI 写作面板：停靠在编辑器右侧的聊天窗。
 * 支持流式回复、多轮对话、停止生成，以及把回复插入或替换到正文。
 */
export const AIWritingPanel = ({
  bridge,
  chapterTitle,
  onClose
}: AIWritingPanelProps): JSX.Element => {
  // AI 服务设置由共用面板加载与保存
  const [settings, setSettings] = useState<LoreAISettings | null>(null)
  // 服务配置默认折叠，只展示当前配置摘要
  const [settingsExpanded, setSettingsExpanded] = useState(false)

  // 会话消息与输入框
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  // 输入框下方的快捷设置：写作模式、提供商与模型
  const [mode, setMode] = useState<AIWritingMode>('free')
  // 最近的提供商/模型选择会持久化，配置失效时自动回退
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(() =>
    localStorage.getItem(LocalStorageKeys.AI_WRITING_PROFILE_ID)
  )
  const [selectedModel, setSelectedModel] = useState<string | null>(() =>
    localStorage.getItem(LocalStorageKeys.AI_WRITING_MODEL)
  )
  // 面板打开时记录的选区长度，用于输入区提示
  const [selectionLength, setSelectionLength] = useState(0)

  // 事件回调需要读取最新消息，使用 ref 同步
  const messagesRef = useRef<ChatMessage[]>([])
  const activeRequestIdRef = useRef<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  // 用户是否停留在消息底部：只有停留时才自动滚动
  const stickToBottomRef = useRef(true)

  // 快捷选择优先；选择失效时回退到写作任务的默认配置
  const activeProfile = settings
    ? settings.profiles.find((profile) => profile.id === selectedProfileId) ??
      settings.profiles.find((profile) => profile.id === settings.defaults.writing) ??
      settings.profiles[0]
    : undefined
  // 可选模型：配置自身的模型始终在列表中，其余来自扫描后启用的模型
  const modelOptions = activeProfile
    ? Array.from(new Set([activeProfile.model, ...activeProfile.enabledModels].filter(Boolean)))
    : []
  const activeModel =
    selectedModel && modelOptions.includes(selectedModel)
      ? selectedModel
      : (activeProfile?.model ?? '')
  const configured = Boolean(activeProfile && activeModel)

  /** 切换提供商：模型回退到该配置的默认模型 */
  const handleProfileSelect = (profileId: string): void => {
    const profile = settings?.profiles.find((item) => item.id === profileId)
    if (!profile) return
    setSelectedProfileId(profile.id)
    setSelectedModel(profile.model)
    localStorage.setItem(LocalStorageKeys.AI_WRITING_PROFILE_ID, profile.id)
    localStorage.setItem(LocalStorageKeys.AI_WRITING_MODEL, profile.model)
  }

  /** 切换模型并记住选择 */
  const handleModelSelect = (model: string): void => {
    setSelectedModel(model)
    localStorage.setItem(LocalStorageKeys.AI_WRITING_MODEL, model)
    if (activeProfile) {
      setSelectedProfileId(activeProfile.id)
      localStorage.setItem(LocalStorageKeys.AI_WRITING_PROFILE_ID, activeProfile.id)
    }
  }

  /** 同步更新消息列表与 ref，保证事件回调读到最新状态 */
  const updateMessages = (updater: (prev: ChatMessage[]) => ChatMessage[]): void => {
    setMessages((prev) => {
      const next = updater(prev)
      messagesRef.current = next
      return next
    })
  }

  /** 刷新输入区展示的选区字数 */
  const refreshSelectionLength = (): void => {
    const snapshot = bridge.getSelectionSnapshot(0)
    setSelectionLength(snapshot?.selectionText.length ?? 0)
  }

  // 面板挂载时读取一次选区
  useEffect(() => {
    refreshSelectionLength()
  }, [bridge])

  // 订阅主进程推送的流事件：只处理当前请求，避免旧请求串入
  useEffect(() => {
    const unsubscribe = window.api.onWritingStreamEvent((event) => {
      if (event.requestId !== activeRequestIdRef.current) return

      if (event.type === 'delta') {
        updateMessages((prev) =>
          prev.map((item) =>
            item.id === event.requestId
              ? { ...item, content: item.content + event.delta }
              : item
          )
        )
        return
      }

      if (event.type === 'done') {
        updateMessages((prev) =>
          prev.map((item) =>
            item.id === event.requestId
              ? { ...item, content: event.text, status: 'done' }
              : item
          )
        )
      } else if (event.type === 'stopped') {
        updateMessages((prev) =>
          prev.map((item) =>
            item.id === event.requestId ? { ...item, status: 'stopped' } : item
          )
        )
      } else if (event.type === 'error') {
        // 显式判断错误类型，后续新增事件类型时不会误入错误分支
        updateMessages((prev) =>
          prev.map((item) =>
            item.id === event.requestId
              ? { ...item, status: 'error', error: event.error }
              : item
          )
        )
      }

      activeRequestIdRef.current = null
      setStreaming(false)
    })

    return unsubscribe
  }, [])

  // 新消息或流式增量到达时，若用户停留在底部则自动滚动
  useEffect(() => {
    if (!stickToBottomRef.current) return
    const container = scrollRef.current
    if (container) container.scrollTop = container.scrollHeight
  }, [messages])

  /**
   * 发起一次生成：
   * history 是本次用户消息之前的会话，prompt 为空表示按上下文续写。
   */
  const runGeneration = async (
    history: ChatMessage[],
    prompt: string,
    displayContent: string
  ): Promise<void> => {
    if (streaming) return
    if (!configured) {
      message.warning('请先在 AI 配置中添加一个服务')
      return
    }

    const snapshot = bridge.getSelectionSnapshot()
    if (!snapshot) {
      message.warning('正文编辑器尚未就绪，请稍后再试')
      return
    }
    // 润色/扩写/缩写必须基于选中文本
    if (AI_WRITING_SELECTION_MODES.includes(mode) && !snapshot.hasSelection) {
      message.warning('当前模式需要先在正文中选中文本')
      return
    }

    const userMessage: ChatMessage = {
      id: createId('u'),
      role: 'user',
      content: displayContent,
      status: 'done',
      prompt
    }
    const requestId = createId('w')
    const assistantMessage: ChatMessage = {
      id: requestId,
      role: 'assistant',
      content: '',
      status: 'streaming',
      hasSelection: snapshot.hasSelection
    }

    const next = [...history, userMessage, assistantMessage]
    messagesRef.current = next
    setMessages(next)
    setStreaming(true)
    activeRequestIdRef.current = requestId
    stickToBottomRef.current = true
    setSelectionLength(snapshot.selectionText.length)

    // 发送给主进程的对话：用户消息使用真实提示词，过滤空的助手消息
    const apiMessages = [...history, userMessage]
      .map((item) => ({
        role: item.role,
        content: item.role === 'user' ? (item.prompt ?? '') : item.content
      }))
      .filter((item, index, list) =>
        item.role === 'assistant'
          ? Boolean(item.content.trim())
          : Boolean(item.content.trim()) || index === list.length - 1
      )

    try {
      const result = await window.api.startWritingStream({
        requestId,
        messages: apiMessages,
        selection: snapshot.selectionText,
        before: snapshot.before,
        after: snapshot.after,
        chapterTitle,
        mode,
        profileId: activeProfile?.id,
        model: activeModel
      })
      if (!result.success) {
        updateMessages((prev) =>
          prev.map((item) =>
            item.id === requestId
              ? { ...item, status: 'error', error: result.error || 'AI 写作失败' }
              : item
          )
        )
        activeRequestIdRef.current = null
        setStreaming(false)
      }
    } catch (error) {
      updateMessages((prev) =>
        prev.map((item) =>
          item.id === requestId
            ? {
                ...item,
                status: 'error',
                error: error instanceof Error ? error.message : 'AI 写作失败'
              }
            : item
        )
      )
      activeRequestIdRef.current = null
      setStreaming(false)
    }
  }

  /** 发送输入框内容；内容为空时按上下文续写 */
  const handleSend = (): void => {
    if (streaming) return
    const prompt = input.trim()
    // 保留有内容的助手消息；失败消息不进入上下文
    const history = messagesRef.current.filter(
      (item) => item.role === 'user' || (item.content.trim() && item.status !== 'error')
    )
    void runGeneration(history, prompt, prompt || '（未填写提示词，按上下文续写）')
    setInput('')
  }

  /** 停止当前生成 */
  const handleStop = (): void => {
    const requestId = activeRequestIdRef.current
    if (requestId) void window.api.cancelWritingStream(requestId)
  }

  /** 开始新对话：清空消息并停止未完成的生成 */
  const handleNewChat = (): void => {
    if (activeRequestIdRef.current) {
      void window.api.cancelWritingStream(activeRequestIdRef.current)
    }
    activeRequestIdRef.current = null
    setStreaming(false)
    messagesRef.current = []
    setMessages([])
    setInput('')
  }

  /** 重新生成指定回复：复用该回复之前的会话与用户提示词 */
  const handleRegenerate = (targetId: string): void => {
    if (streaming) return
    const current = messagesRef.current
    const index = current.findIndex((item) => item.id === targetId)
    if (index < 0) return

    let userIndex = -1
    for (let i = index - 1; i >= 0; i--) {
      if (current[i].role === 'user') {
        userIndex = i
        break
      }
    }
    if (userIndex < 0) return

    const history = current.slice(0, userIndex)
    const userMessage = current[userIndex]
    void runGeneration(history, userMessage.prompt ?? '', userMessage.content)
  }

  /** 把回复写入正文：替换当前选区或在光标处插入 */
  const handleApply = (chatMessage: ChatMessage, mode: 'replace' | 'insert'): void => {
    const text = chatMessage.content.trim()
    if (!text) return

    if (mode === 'replace') {
      const snapshot = bridge.getSelectionSnapshot(0)
      if (!snapshot?.hasSelection) {
        message.warning('正文中已没有选中的内容，请改用“插入”')
        return
      }
      bridge.replaceSelection(text)
    } else {
      bridge.insertText(text)
    }

    message.success(mode === 'replace' ? '已替换选中内容' : '已插入到光标处')
  }

  /** 复制回复内容 */
  const handleCopy = (text: string): void => {
    void navigator.clipboard
      .writeText(text)
      .then(() => message.success('已复制'))
      .catch(() => message.error('复制失败'))
  }

  const lastAssistantId = [...messages].reverse().find((item) => item.role === 'assistant')?.id

  return (
    <div className='flex h-full w-[360px] shrink-0 flex-col border-l border-gray-200 bg-white'>
      {/* 面板标题栏：新对话、服务设置与关闭 */}
      <div className='flex shrink-0 items-center justify-between border-b border-gray-200 px-3 py-2'>
        <div className='min-w-0'>
          <div className='flex items-center gap-2 text-sm font-medium text-gray-700'>
            <EditOutlined className='text-indigo-500' />
            AI 写作
          </div>
          <div className='truncate text-[11px] text-gray-400'>
            {settings
              ? activeProfile
                ? `${activeProfile.name} · ${activeModel}`
                : '未配置服务'
              : '加载中…'}
          </div>
        </div>
        <div className='flex shrink-0 items-center gap-0.5'>
          <Tooltip title='新对话'>
            <Button
              size='small'
              type='text'
              icon={<PlusOutlined />}
              onClick={handleNewChat}
              disabled={messages.length === 0 && !streaming}
            />
          </Tooltip>
          <Tooltip title={settingsExpanded ? '收起服务设置' : '展开服务设置'}>
            <Button
              size='small'
              type='text'
              icon={<SettingOutlined />}
              onClick={() => setSettingsExpanded((prev) => !prev)}
            />
          </Tooltip>
          <Tooltip title='关闭面板'>
            <Button size='small' type='text' icon={<CloseOutlined />} onClick={onClose} />
          </Tooltip>
        </div>
      </div>

      {/* 服务配置：始终挂载以加载设置，折叠时仅隐藏 */}
      <div className={settingsExpanded ? 'shrink-0 border-b border-gray-200' : 'hidden'}>
        <LoreAISettingsPanel task='writing' onSettingsChange={setSettings} />
      </div>

      {/* 消息列表 */}
      <div
        ref={scrollRef}
        className='flex-1 overflow-auto px-3 py-3'
        onScroll={(event) => {
          const el = event.currentTarget
          stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
        }}
      >
        {messages.length === 0 ? (
          <div className='flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-xs text-gray-400'>
            <EditOutlined className='text-2xl text-gray-300' />
            <div>输入写作要求开始对话</div>
            <div>留空发送将按当前上下文续写</div>
          </div>
        ) : (
          <div className='space-y-3'>
            {messages.map((item) =>
              item.role === 'user' ? (
                <div key={item.id} className='flex justify-end'>
                  <div className='max-w-[85%] whitespace-pre-wrap break-words rounded-lg bg-indigo-500 px-3 py-2 text-sm text-white'>
                    {item.content}
                  </div>
                </div>
              ) : (
                <div key={item.id} className='space-y-1'>
                  <div className='whitespace-pre-wrap break-words rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700'>
                    {item.content}
                    {item.status === 'streaming' && (
                      <span className='ml-0.5 inline-block animate-pulse text-indigo-500'>▍</span>
                    )}
                    {item.status === 'streaming' && !item.content && (
                      <span className='text-xs text-gray-400'>正在生成…</span>
                    )}
                  </div>

                  {item.status === 'error' && (
                    <div className='text-xs text-red-500'>{item.error || '生成失败'}</div>
                  )}
                  {item.status === 'stopped' && (
                    <div className='text-xs text-gray-400'>已停止生成</div>
                  )}

                  {item.content.trim() && item.status !== 'streaming' && (
                    <div className='flex flex-wrap items-center gap-1'>
                      <Button
                        size='small'
                        type='text'
                        onClick={() => handleApply(item, 'insert')}
                      >
                        插入
                      </Button>
                      {item.hasSelection && (
                        <Button
                          size='small'
                          type='text'
                          onClick={() => handleApply(item, 'replace')}
                        >
                          替换选区
                        </Button>
                      )}
                      <Tooltip title='复制'>
                        <Button
                          size='small'
                          type='text'
                          icon={<CopyOutlined />}
                          onClick={() => handleCopy(item.content)}
                        />
                      </Tooltip>
                      {item.id === lastAssistantId && !streaming && (
                        <Button
                          size='small'
                          type='text'
                          icon={<ReloadOutlined />}
                          onClick={() => handleRegenerate(item.id)}
                        >
                          重新生成
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )
            )}
          </div>
        )}
      </div>

      {/* 输入框与快捷设置：输入框已抽成独立组件 */}
      <AIWritingComposer
        value={input}
        onChange={setInput}
        onSend={handleSend}
        onStop={handleStop}
        streaming={streaming}
        disabled={!configured}
        selectionLength={selectionLength}
        onFocus={refreshSelectionLength}
      >
        <div className='space-y-1.5'>
          {/* 第一行：模式与提供商 */}
          <div className='flex items-center gap-1.5'>
            <Select
              size='small'
              className='w-[84px] shrink-0'
              value={mode}
              onChange={(value: AIWritingMode) => setMode(value)}
              options={(Object.keys(AI_WRITING_MODE_LABELS) as AIWritingMode[]).map((item) => ({
                value: item,
                label: AI_WRITING_MODE_LABELS[item]
              }))}
            />
            <Select
              size='small'
              className='min-w-0 flex-1'
              value={activeProfile?.id}
              placeholder='选择提供商'
              disabled={!settings || settings.profiles.length === 0}
              onChange={handleProfileSelect}
              options={(settings?.profiles ?? []).map((profile) => ({
                value: profile.id,
                label: profile.name
              }))}
            />
          </div>
          {/* 第二行：模型 */}
          <Select
            size='small'
            className='w-full'
            value={activeModel || undefined}
            placeholder='选择模型'
            showSearch
            disabled={!activeProfile}
            onChange={handleModelSelect}
            options={modelOptions.map((model) => ({ value: model, label: model }))}
          />
        </div>
      </AIWritingComposer>
    </div>
  )
}
