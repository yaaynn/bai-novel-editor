import { useCallback, useEffect, useRef, useState } from 'react'
import type { AIWritingStreamRequest } from '../../../utils/ai-writing'

/** 工具侧 AI 生成参数 */
export interface ToolAIGenerateOptions {
  /** 系统提示词：工具生成模式下主进程只使用它 */
  systemPrompt: string
  /** 用户提示词 */
  userPrompt: string
  /** 采样温度，默认 0.9 */
  temperature?: number
  /** 最大输出 token，默认 2048 */
  maxTokens?: number
  /** 生成完成回调，参数为完整文本 */
  onDone?: (text: string) => void
  /** 失败或取消前的错误回调 */
  onError?: (error: string) => void
}

/** useToolAIWriting 返回值 */
export interface ToolAIWritingState {
  /** 是否正在生成 */
  streaming: boolean
  /** 当前已接收的流式文本 */
  streamText: string
  /** 发起生成，返回是否成功受理 */
  generate: (options: ToolAIGenerateOptions) => Promise<boolean>
  /** 取消当前生成 */
  cancel: () => void
}

/**
 * 工具侧 AI 流式调用。
 * 统一管理请求 id、事件订阅与取消，两个工具共用；请求标记为 purpose='tool'，
 * 主进程只使用调用方提供的系统提示词，不追加写作指令。
 */
export function useToolAIWriting(): ToolAIWritingState {
  const [streaming, setStreaming] = useState(false)
  const [streamText, setStreamText] = useState('')
  // 当前请求 id：事件回调只处理与它匹配的事件
  const requestIdRef = useRef<string | null>(null)
  // 已接收文本：部分事件不带完整文本，需要自行累积
  const textRef = useRef('')
  // 保存本次生成的回调，供事件回调读取
  const callbacksRef = useRef<Pick<ToolAIGenerateOptions, 'onDone' | 'onError'>>({})

  // 订阅流式事件；组件卸载时退订并取消未完成请求
  useEffect(() => {
    const unsubscribe = window.api.onWritingStreamEvent((event) => {
      if (event.requestId !== requestIdRef.current) return

      switch (event.type) {
        case 'delta':
          // 增量文本：追加后同步到界面
          textRef.current += event.delta
          setStreamText(textRef.current)
          break
        case 'done':
          // 完成事件带完整文本时以它为准，避免丢字
          requestIdRef.current = null
          setStreaming(false)
          if (typeof event.text === 'string' && event.text) textRef.current = event.text
          setStreamText(textRef.current)
          callbacksRef.current.onDone?.(textRef.current)
          break
        case 'stopped':
          requestIdRef.current = null
          setStreaming(false)
          break
        case 'error':
          requestIdRef.current = null
          setStreaming(false)
          callbacksRef.current.onError?.(event.error || 'AI 生成失败')
          break
        case 'notice':
          // 工具生成不使用写作通知，忽略
          break
      }
    })

    return () => {
      unsubscribe()
      // 卸载时取消尚未完成的请求，避免后台继续生成
      const pendingId = requestIdRef.current
      if (pendingId) void window.api.cancelWritingStream(pendingId)
    }
  }, [])

  /** 取消当前生成 */
  const cancel = useCallback((): void => {
    const pendingId = requestIdRef.current
    requestIdRef.current = null
    setStreaming(false)
    if (pendingId) void window.api.cancelWritingStream(pendingId)
  }, [])

  /** 发起一次工具生成 */
  const generate = useCallback(async (options: ToolAIGenerateOptions): Promise<boolean> => {
    // 先取消上一次未完成的请求，保证同一时刻只有一个生成
    const previousId = requestIdRef.current
    if (previousId) void window.api.cancelWritingStream(previousId)

    const requestId = `tool_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    requestIdRef.current = requestId
    callbacksRef.current = { onDone: options.onDone, onError: options.onError }
    textRef.current = ''
    setStreamText('')
    setStreaming(true)

    const request: AIWritingStreamRequest = {
      requestId,
      messages: [{ role: 'user', content: options.userPrompt }],
      selection: '',
      before: '',
      after: '',
      mode: 'free',
      // 工具生成标记：主进程据此跳过写作指令与背景
      purpose: 'tool',
      systemPrompt: options.systemPrompt,
      context: {
        beforeLength: 0,
        afterLength: 0,
        historyLimit: 0,
        includeChapterTitle: false,
        includeSelection: false
      },
      temperature: options.temperature ?? 0.9,
      maxTokens: options.maxTokens ?? 2048
    }

    try {
      const result = await window.api.startWritingStream(request)
      if (!result.success) {
        requestIdRef.current = null
        setStreaming(false)
        callbacksRef.current.onError?.(result.error || 'AI 请求失败，请检查模型配置')
        return false
      }
      return true
    } catch (error) {
      requestIdRef.current = null
      setStreaming(false)
      callbacksRef.current.onError?.(error instanceof Error ? error.message : 'AI 请求失败')
      return false
    }
  }, [])

  return { streaming, streamText, generate, cancel }
}
