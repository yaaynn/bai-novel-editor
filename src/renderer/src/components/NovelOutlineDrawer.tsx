import { JSX, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ModalDialog } from './ModalDialog'
import type { VolumeInfo } from '../types/novel'
import { CodeMirrorNovelEditor, type CodeMirrorNovelEditorHandle } from './CodeMirrorNovelEditor'
import { createEditorBridge } from '../editor/editor-bridge'
import { SymbolInputBar } from './SymbolInputBar'
import { NovelOutlineAI } from './NovelOutlineAI'

interface NovelOutlineDrawerProps {
  /** 是否显示大纲抽屉 */
  open: boolean
  /** 小说名称，用于抽屉标题 */
  novelName: string
  /** 当前小说的卷列表 */
  volumes: VolumeInfo[]
  /** 全书总大纲 */
  overallOutline?: string
  /** 打开时优先选中的卷；为空表示总大纲 */
  initialVolumeId?: string | null
  /** 关闭抽屉 */
  onClose: () => void
  /** 大纲内容变化：volumeId 为空表示总大纲 */
  onChange: (volumeId: string | null, outline: string) => void
}

/** 输入停顿多久后自动保存（毫秒） */
const SAVE_DELAY = 500

/** 保存状态：输入中或已保存 */
type SaveStatus = 'typing' | 'saved'

/**
 * 小说大纲抽屉：左侧切换总大纲/各卷大纲，右侧使用 Markdown 编辑器编辑。
 * 编辑结果通过 onChange 交给上层写入 .chapter 索引文件，支持自动保存与手动保存。
 */
export const NovelOutlineDrawer = (props: NovelOutlineDrawerProps): JSX.Element => {
  const { open, volumes, overallOutline } = props

  // 当前选中的卷；null 表示总大纲
  const [selectedVolumeId, setSelectedVolumeId] = useState<string | null>(null)
  // 编辑区草稿：不直接使用 props，避免自动保存刷新时打断输入
  const [draft, setDraft] = useState('')
  // 保存状态提示
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved')
  // AI 大纲助手弹窗
  const [aiOpen, setAiOpen] = useState(false)

  // 大纲编辑器实例与桥接对象
  const editorRef = useRef<CodeMirrorNovelEditorHandle>(null)
  const editorBridge = useMemo(() => createEditorBridge(), [])

  // 回调与选中状态使用 ref，保证防抖计时器触发时读到最新值
  const onChangeRef = useRef(props.onChange)
  onChangeRef.current = props.onChange
  const selectedVolumeIdRef = useRef<string | null>(null)
  const draftRef = useRef('')
  // 上次已保存的文本：内容未变化时不重复写盘
  const savedTextRef = useRef('')
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // 抽屉是否已完成本次打开的初始化
  const initializedRef = useRef(false)

  /** 读取指定目标当前的大纲文本 */
  const readOutline = useCallback(
    (volumeId: string | null): string => {
      if (volumeId === null) return overallOutline ?? ''
      return volumes.find((volume) => volume.id === volumeId)?.outline ?? ''
    },
    [volumes, overallOutline]
  )

  /** 立即把当前草稿提交给上层，并清掉待执行的计时器 */
  const flush = useCallback((): void => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    const text = draftRef.current
    if (text === savedTextRef.current) return
    savedTextRef.current = text
    onChangeRef.current(selectedVolumeIdRef.current, text)
    setSaveStatus('saved')
  }, [])

  // 抽屉打开时初始化目标与草稿；编辑过程中不跟随 props 覆盖草稿
  useEffect(() => {
    if (!open) {
      initializedRef.current = false
      setAiOpen(false)
      return
    }
    if (initializedRef.current) return
    initializedRef.current = true

    const preferredId =
      props.initialVolumeId && volumes.some((volume) => volume.id === props.initialVolumeId)
        ? props.initialVolumeId
        : null
    const text = readOutline(preferredId)

    setSelectedVolumeId(preferredId)
    selectedVolumeIdRef.current = preferredId
    setDraft(text)
    draftRef.current = text
    savedTextRef.current = text
    setSaveStatus('saved')
  }, [open, props.initialVolumeId, readOutline, volumes])

  // 选中的卷被删除时自动回退到总大纲
  useEffect(() => {
    if (!open || selectedVolumeId === null) return
    if (volumes.some((volume) => volume.id === selectedVolumeId)) return

    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    const text = overallOutline ?? ''
    setSelectedVolumeId(null)
    selectedVolumeIdRef.current = null
    setDraft(text)
    draftRef.current = text
    savedTextRef.current = text
    setSaveStatus('saved')
  }, [open, selectedVolumeId, volumes, overallOutline])

  // 组件销毁前把尚未写入的内容交给上层，避免切换标签时丢失
  useEffect(() => {
    return () => {
      if (!saveTimerRef.current) return
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
      const text = draftRef.current
      if (text === savedTextRef.current) return
      savedTextRef.current = text
      onChangeRef.current(selectedVolumeIdRef.current, text)
    }
  }, [])

  // 抽屉打开时，Ctrl/Cmd+S 优先保存大纲而不是章节
  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return
      event.preventDefault()
      event.stopPropagation()
      flush()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [open, flush])

  /** 切换总大纲/卷大纲：先保存旧目标，再载入新目标 */
  const handleSelect = (volumeId: string | null): void => {
    if (volumeId === selectedVolumeIdRef.current) return
    flush()

    const text = readOutline(volumeId)
    setSelectedVolumeId(volumeId)
    selectedVolumeIdRef.current = volumeId
    setDraft(text)
    draftRef.current = text
    savedTextRef.current = text
    setSaveStatus('saved')
  }

  /** 输入变化：更新草稿并延迟保存 */
  const handleChange = (value: string): void => {
    setDraft(value)
    draftRef.current = value
    setSaveStatus('typing')

    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
    }
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null
      const text = draftRef.current
      if (text === savedTextRef.current) return
      savedTextRef.current = text
      onChangeRef.current(selectedVolumeIdRef.current, text)
      setSaveStatus('saved')
    }, SAVE_DELAY)
  }

  /** 关闭抽屉：先把未保存内容落盘 */
  const handleClose = (): void => {
    flush()
    props.onClose()
  }

  /** 应用 AI 结果并保留在编辑器中，等待自动保存 */
  const handleReplaceOutline = (text: string): void => {
    handleChange(text)
    editorRef.current?.focus()
  }

  const selectedVolume = selectedVolumeId
    ? volumes.find((volume) => volume.id === selectedVolumeId)
    : null
  const selectedTitle = selectedVolume?.title ?? '总大纲'
  const placeholder = selectedVolume
    ? '记录本卷的情节走向、人物安排与关键事件…'
    : '记录全书主线、主题、主要人物与整体走向…'

  return (
    <ModalDialog
      open={open}
      title={`大纲 · ${props.novelName}`}
      width={860}
      onClose={handleClose}
      boxClassName="flex h-[90vh] max-h-[90vh] flex-col overflow-hidden"
      bodyClassName="min-h-0 flex-1 overflow-hidden"
    >
      <div className="flex h-full min-h-0 gap-4">
        {/* 左侧大纲列表 */}
        <aside className="flex w-48 shrink-0 flex-col gap-1 overflow-y-auto border-r border-ai-border pr-2">
          <button
            type="button"
            onClick={() => handleSelect(null)}
            className={`flex items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors ${
              selectedVolumeId === null
                ? 'bg-primary/10 font-medium text-primary'
                : 'text-ai-muted hover:bg-base-200'
            }`}
          >
            <span className="mdi mdi-book-open-page-variant" aria-hidden="true" />
            <span className="truncate">总大纲</span>
          </button>

          {volumes.map((volume) => (
            <button
              key={volume.id}
              type="button"
              onClick={() => handleSelect(volume.id)}
              className={`flex items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors ${
                selectedVolumeId === volume.id
                  ? 'bg-primary/10 font-medium text-primary'
                  : 'text-ai-muted hover:bg-base-200'
              }`}
            >
              <span className="mdi mdi-folder-outline shrink-0 text-warning" aria-hidden="true" />
              <span className="truncate">{volume.title}</span>
              {/* 有内容的卷显示一个轻量标记，方便区分 */}
              {volume.outline?.trim() ? (
                <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              ) : null}
            </button>
          ))}

          {volumes.length === 0 ? (
            <div className="px-3 py-2 text-xs text-ai-muted">暂无卷，可先新建卷</div>
          ) : null}
        </aside>

        {/* 右侧编辑区 */}
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="mb-1 flex shrink-0 items-center justify-between gap-3">
            <div className="min-w-0 truncate text-sm font-medium text-ai-text-strong">
              {selectedTitle}
            </div>
            <div className="shrink-0 text-xs text-ai-muted">
              {draft.length} 字 · {saveStatus === 'typing' ? '未保存' : '已保存'}
            </div>
          </div>

          {/* 编辑工具栏：保存、撤销重做、Markdown 格式、AI 大纲 */}
          <div className="mb-2 flex shrink-0 flex-wrap items-center gap-1 border-b border-ai-border pb-2">
            <button
              type="button"
              className="btn btn-sm"
              disabled={saveStatus === 'saved'}
              onClick={flush}
            >
              <span className="mdi mdi-content-save-outline" aria-hidden="true" />
              保存
            </button>
            <span className="mx-1 h-4 w-px bg-ai-border" />
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              aria-label="撤销"
              title="撤销"
              onClick={() => editorRef.current?.undo()}
            >
              <span className="mdi mdi-undo" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              aria-label="重做"
              title="重做"
              onClick={() => editorRef.current?.redo()}
            >
              <span className="mdi mdi-redo" aria-hidden="true" />
            </button>
            <span className="mx-1 h-4 w-px bg-ai-border" />
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              aria-label="粗体"
              title="粗体"
              onClick={() => editorRef.current?.wrapSelection('**', '**', '粗体')}
            >
              <span className="mdi mdi-format-bold" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              aria-label="斜体"
              title="斜体"
              onClick={() => editorRef.current?.wrapSelection('*', '*', '斜体')}
            >
              <span className="mdi mdi-format-italic" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              aria-label="删除线"
              title="删除线"
              onClick={() => editorRef.current?.wrapSelection('~~', '~~', '删除线')}
            >
              <span className="mdi mdi-format-strikethrough" aria-hidden="true" />
            </button>
            <details className="dropdown dropdown-bottom">
              <summary className="btn btn-ghost btn-sm list-none">标题</summary>
              <ul className="menu dropdown-content z-20 mt-1 w-32 rounded-box border border-ai-border bg-base-100 p-1 shadow">
                {[1, 2, 3].map((level) => (
                  <li key={level}>
                    <button
                      type="button"
                      onClick={(event) => {
                        editorRef.current?.setHeading(level)
                        event.currentTarget.closest('details')?.removeAttribute('open')
                      }}
                    >
                      {level} 级标题
                    </button>
                  </li>
                ))}
              </ul>
            </details>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              aria-label="无序列表"
              title="无序列表"
              onClick={() => editorRef.current?.toggleLinePrefix('- ')}
            >
              <span className="mdi mdi-format-list-bulleted" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              aria-label="有序列表"
              title="有序列表"
              onClick={() => editorRef.current?.toggleLinePrefix('1. ')}
            >
              <span className="mdi mdi-format-list-numbered" aria-hidden="true" />
            </button>

            <div className="ml-auto">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setAiOpen(true)}
              >
                <span className="mdi mdi-robot-outline" aria-hidden="true" />
                AI 大纲
              </button>
            </div>
          </div>

          {/* Markdown 编辑器：切换目标时重建，保证各目标撤销历史独立 */}
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-md border border-ai-border">
            <CodeMirrorNovelEditor
              key={selectedVolumeId ?? 'overall'}
              ref={editorRef}
              value={draft}
              onChange={handleChange}
              bridge={editorBridge}
            />
            {/* 空内容提示：编辑器本身不支持 placeholder */}
            {draft.length === 0 ? (
              <div className="pointer-events-none absolute left-14 top-10 text-sm text-ai-muted opacity-70">
                {placeholder}
              </div>
            ) : null}
          </div>

          {/* 快捷符号条：与正文编辑器保持一致 */}
          <SymbolInputBar onInsert={(text) => editorRef.current?.insertMarkdown(text)} />
        </section>
      </div>

      {/* AI 大纲助手：关闭时卸载，未完成请求会随组件卸载取消 */}
      {aiOpen ? (
        <NovelOutlineAI
          open={aiOpen}
          novelName={props.novelName}
          targetLabel={selectedTitle}
          targetVolumeId={selectedVolumeId}
          volumes={volumes}
          overallOutline={overallOutline}
          currentOutline={draft}
          onClose={() => setAiOpen(false)}
          onInsert={(text) => editorRef.current?.insertMarkdown(text)}
          onReplace={handleReplaceOutline}
        />
      ) : null}
    </ModalDialog>
  )
}
