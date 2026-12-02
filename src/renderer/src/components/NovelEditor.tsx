import {
  JSX,
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
  forwardRef,
  useImperativeHandle
} from 'react'
import { Spin, message, Tooltip, Button, Divider, Switch, Popover } from 'antd'
import {
  LoadingOutlined,
  SaveOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  TagsOutlined,
  RobotOutlined,
  EditOutlined,
  BoldOutlined,
  ItalicOutlined,
  StrikethroughOutlined,
  UnorderedListOutlined,
  OrderedListOutlined,
  LinkOutlined,
  UndoOutlined,
  RedoOutlined
} from '@ant-design/icons'
import { ChapterInfo, VolumeInfo } from '../types/novel'
import { LocalStorageKeys } from '../utils/LocalStorageKeys'
import { LoreExtractModal } from './LoreExtractModal'
import { AIWritingPanel } from './AIWritingPanel'
import { createEditorBridge } from '../editor/editor-bridge'
import {
  CodeMirrorNovelEditor,
  type CodeMirrorNovelEditorHandle
} from './CodeMirrorNovelEditor'

/** 自动保存防抖时长（毫秒） */
const AUTO_SAVE_DELAY = 3000

interface NovelEditorProps {
  novelPath: string
  chapterInfo: ChapterInfo
  /** 全书卷与章节：AI 写作面板引用章节时使用 */
  chapterVolumes: VolumeInfo[]
  initialContent?: string
  onSave: (content: string) => Promise<boolean>
  onContentChange: (content: string) => void
  /** 未保存状态变化时通知父组件（用于切换章节、关闭 Tab 前的保护） */
  onDirtyChange?: (dirty: boolean) => void
}

/** 暴露给父组件的命令式方法，供切换章节前查询/触发保存 */
export interface NovelEditorHandle {
  isDirty: () => boolean
  save: () => Promise<boolean>
}

export const NovelEditor = forwardRef<NovelEditorHandle, NovelEditorProps>((props, ref): JSX.Element => {
  // CodeMirror 命令句柄：工具栏按钮通过它操作选区与行前缀
  const codeMirrorRef = useRef<CodeMirrorNovelEditorHandle>(null)
  // 编辑器桥接对象：AI 写作通过它读取选区与写回结果，与具体编辑器解耦
  const editorBridge = useMemo(() => createEditorBridge(), [])
  const [content, setContent] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isDirty, setIsDirty] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  // 设定浮层、AI 提取弹窗与 AI 写作面板
  const [loreMenuOpen, setLoreMenuOpen] = useState(false)
  const [extractModalOpen, setExtractModalOpen] = useState(false)
  const [aiWritingOpen, setAiWritingOpen] = useState(false)
  // 自动保存开关：默认开启，用户选择会持久化到 localStorage
  const [autoSave, setAutoSave] = useState<boolean>(
    () => localStorage.getItem(LocalStorageKeys.NOVEL_AUTO_SAVE) !== 'false'
  )
  // 最近一次自动保存的时间，仅用于工具栏提示
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<string | null>(null)
  const lastSavedContent = useRef('')
  // 记录当前已加载的章节 id：章节元数据（如重命名）变化时不应重新加载内容，避免覆盖未保存的编辑
  const loadedChapterIdRef = useRef<string | null>(null)

  // 加载章节内容：仅在切换章节时执行，同一章节的 initialContent 更新不触发
  useEffect(() => {
    if (loadedChapterIdRef.current === props.chapterInfo.id) return
    loadedChapterIdRef.current = props.chapterInfo.id

    if (props.initialContent !== undefined) {
      // 使用预加载的内容
      setContent(props.initialContent)
      lastSavedContent.current = props.initialContent
      setIsDirty(false)
      setIsLoading(false)
    } else {
      loadChapterContent()
    }
  }, [props.chapterInfo.id, props.initialContent])

  const loadChapterContent = async (): Promise<void> => {
    setIsLoading(true)
    try {
      const filePath = `${props.novelPath}/${props.chapterInfo.file}`
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const fileContent = await window.api.readFile(filePath)
      setContent(fileContent)
      lastSavedContent.current = fileContent
      setIsDirty(false)
    } catch (error) {
      message.error('加载章节内容失败')
      console.error(error)
    } finally {
      setIsLoading(false)
    }
  }

  // 保存章节内容
  // silent 为 true 时用于自动保存：不弹全局成功提示，只在工具栏展示时间
  const saveContent = useCallback(async (silent = false): Promise<boolean> => {
    // 没有修改时直接视为成功，避免无意义的写盘
    if (!isDirty) return true

    setIsSaving(true)
    try {
      const success = await props.onSave(content)
      if (success) {
        lastSavedContent.current = content
        setIsDirty(false)
        if (silent) {
          // 自动保存只更新时间提示
          setLastAutoSavedAt(new Date().toLocaleTimeString('zh-CN', { hour12: false }))
        } else {
          message.success('保存成功')
        }
        return true
      }
      message.error(silent ? '自动保存失败' : '保存失败')
      return false
    } catch (error) {
      message.error(silent ? '自动保存失败' : '保存失败')
      console.error(error)
      return false
    } finally {
      setIsSaving(false)
    }
  }, [content, isDirty, props])

  // 内容变化
  const handleContentChange = (newContent: string): void => {
    setContent(newContent)
    setIsDirty(newContent !== lastSavedContent.current)
    props.onContentChange(newContent)
  }

  // 计算字数（去除 Markdown 标记）
  const calculateWordCount = (text: string): { chinese: number; english: number; total: number } => {
    // 去除 Markdown 语法
    const cleanText = text
      .replace(/#{1,6}\s/g, '') // 标题
      .replace(/\*\*(.+?)\*\*/g, '$1') // 粗体
      .replace(/\*(.+?)\*/g, '$1') // 斜体
      .replace(/~~(.+?)~~/g, '$1') // 删除线
      .replace(/`(.+?)`/g, '$1') // 行内代码
      .replace(/```[\s\S]*?```/g, '') // 代码块
      .replace(/\[(.+?)\]\(.+?\)/g, '$1') // 链接
      .replace(/!\[.+?\]\(.+?\)/g, '') // 图片
      .replace(/\|.+\|/g, '') // 表格
      .replace(/>\s/g, '') // 引用
      .replace(/-\s/g, '') // 列表
      .replace(/\d+\.\s/g, '') // 有序列表
      .trim()

    // 中文字符数
    const chineseChars = (cleanText.match(/[\u4e00-\u9fa5]/g) || []).length

    // 英文单词数
    const englishWords = (cleanText.replace(/[\u4e00-\u9fa5]/g, ' ')
      .match(/[a-zA-Z]+/g) || []).length

    return {
      chinese: chineseChars,
      english: englishWords,
      total: chineseChars + englishWords
    }
  }

  const wordCount = calculateWordCount(content)
  // 假设阅读速度：中文 400字/分钟，英文 200词/分钟
  const readingTimeMinutes = Math.ceil(wordCount.chinese / 400 + wordCount.english / 200)

  // 键盘快捷键：Ctrl+S / Cmd+S 保存
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        saveContent()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [saveContent])

  // 自动保存：停止输入 AUTO_SAVE_DELAY 毫秒后静默保存
  // 依赖 content 使每次输入都会重置计时，实现防抖
  useEffect(() => {
    if (!autoSave || !isDirty || isSaving || isLoading) return

    const timer = window.setTimeout(() => {
      void saveContent(true)
    }, AUTO_SAVE_DELAY)

    return () => window.clearTimeout(timer)
  }, [autoSave, isDirty, isSaving, isLoading, content, saveContent])

  // 切换自动保存开关并持久化，下次打开仍保持该设置
  const handleToggleAutoSave = (checked: boolean): void => {
    setAutoSave(checked)
    localStorage.setItem(LocalStorageKeys.NOVEL_AUTO_SAVE, String(checked))
  }

  // 向父组件同步未保存状态
  useEffect(() => {
    props.onDirtyChange?.(isDirty)
  }, [isDirty])

  // 暴露命令式方法：父组件在切换章节前调用 isDirty / save
  useImperativeHandle(
    ref,
    () => ({
      isDirty: () => isDirty,
      save: saveContent
    }),
    [isDirty, saveContent]
  )

  if (isLoading) {
    return (
      <div className='h-full w-full flex justify-center items-center bg-gray-50'>
        <Spin indicator={<LoadingOutlined spin />} size='large' />
      </div>
    )
  }

  return (
    <div className='h-full w-full flex flex-col'>
      {/* 工具栏 */}
      <div className='flex items-center justify-between px-4 py-2 bg-gray-100 border-b border-gray-200'>
        <div className='flex items-center gap-2'>
          <span className='font-medium text-gray-700'>{props.chapterInfo.title}</span>
          {isDirty && (
            <span className='text-xs text-orange-500 bg-orange-100 px-2 py-0.5 rounded'>未保存</span>
          )}
        </div>
        <div className='flex items-center gap-3'>
          <Popover
            trigger='click'
            placement='bottomRight'
            title='写作辅助'
            open={loreMenuOpen}
            onOpenChange={setLoreMenuOpen}
            content={
              <div className='w-52 space-y-2'>
                <div className='text-[11px] leading-4 text-gray-400'>
                  CodeMirror 试验版暂未接入设定高亮与自动完成，后续会以编辑器扩展形式恢复。
                </div>
                <Divider className='my-2' />
                <Button
                  block
                  size='small'
                  icon={<RobotOutlined />}
                  onClick={() => {
                    setLoreMenuOpen(false)
                    setExtractModalOpen(true)
                  }}
                >
                  从本章提取设定
                </Button>
              </div>
            }
          >
            <Tooltip title='设定工具'>
              <Button size='small' type='text' icon={<TagsOutlined />}>
                设定
              </Button>
            </Tooltip>
          </Popover>
          <Tooltip title='AI 写作：续写、润色、扩写、缩写'>
            <Button
              size='small'
              type={aiWritingOpen ? 'primary' : 'text'}
              icon={<EditOutlined />}
              onClick={() => setAiWritingOpen((prev) => !prev)}
            >
              AI 写作
            </Button>
          </Tooltip>
          {lastAutoSavedAt && (
            <span className='text-xs text-gray-400'>已自动保存 {lastAutoSavedAt}</span>
          )}
          <Tooltip title='开启后停止输入 3 秒自动保存'>
            <span className='flex items-center gap-1 text-xs text-gray-600'>
              <Switch size='small' checked={autoSave} onChange={handleToggleAutoSave} />
              自动保存
            </span>
          </Tooltip>
          <Tooltip title='保存 (Ctrl/Cmd+S)'>
            <Button
              type='primary'
              icon={<SaveOutlined />}
              onClick={() => saveContent()}
              loading={isSaving}
              disabled={!isDirty}
              size='small'
            >
              保存
            </Button>
          </Tooltip>
        </div>
      </div>

      {/* Markdown 格式工具栏：命令直接作用于 CodeMirror 选区 */}
      <div className='flex items-center gap-1 px-3 py-1 bg-white border-b border-gray-200 shrink-0'>
        <Tooltip title='撤销'>
          <Button size='small' type='text' icon={<UndoOutlined />} onClick={() => codeMirrorRef.current?.undo()} />
        </Tooltip>
        <Tooltip title='重做'>
          <Button size='small' type='text' icon={<RedoOutlined />} onClick={() => codeMirrorRef.current?.redo()} />
        </Tooltip>
        <Divider type='vertical' className='mx-1 my-0' />
        <Tooltip title='粗体'>
          <Button
            size='small'
            type='text'
            icon={<BoldOutlined />}
            onClick={() => codeMirrorRef.current?.wrapSelection('**', '**', '粗体')}
          />
        </Tooltip>
        <Tooltip title='斜体'>
          <Button
            size='small'
            type='text'
            icon={<ItalicOutlined />}
            onClick={() => codeMirrorRef.current?.wrapSelection('*', '*', '斜体')}
          />
        </Tooltip>
        <Tooltip title='删除线'>
          <Button
            size='small'
            type='text'
            icon={<StrikethroughOutlined />}
            onClick={() => codeMirrorRef.current?.wrapSelection('~~', '~~', '删除线')}
          />
        </Tooltip>
        <Divider type='vertical' className='mx-1 my-0' />
        {[1, 2, 3].map((level) => (
          <Tooltip key={level} title={`${level} 级标题`}>
            <Button
              size='small'
              type='text'
              className='font-medium'
              onClick={() => codeMirrorRef.current?.setHeading(level)}
            >
              H{level}
            </Button>
          </Tooltip>
        ))}
        <Divider type='vertical' className='mx-1 my-0' />
        <Tooltip title='引用'>
          <Button
            size='small'
            type='text'
            onClick={() => codeMirrorRef.current?.toggleLinePrefix('> ')}
          >
            引用
          </Button>
        </Tooltip>
        <Tooltip title='无序列表'>
          <Button
            size='small'
            type='text'
            icon={<UnorderedListOutlined />}
            onClick={() => codeMirrorRef.current?.toggleLinePrefix('- ')}
          />
        </Tooltip>
        <Tooltip title='有序列表'>
          <Button
            size='small'
            type='text'
            icon={<OrderedListOutlined />}
            onClick={() => codeMirrorRef.current?.toggleLinePrefix('1. ')}
          />
        </Tooltip>
        <Divider type='vertical' className='mx-1 my-0' />
        <Tooltip title='链接'>
          <Button
            size='small'
            type='text'
            icon={<LinkOutlined />}
            onClick={() => codeMirrorRef.current?.insertLink()}
          />
        </Tooltip>
        <span className='ml-auto text-[11px] text-gray-400'>Markdown</span>
      </div>

      {/* 编辑器与 AI 写作面板：面板停靠右侧，正文自适应缩窄 */}
      <div className='flex flex-1 overflow-hidden'>
        <div className='min-w-0 flex-1 overflow-hidden'>
          <CodeMirrorNovelEditor
            // 切换章节时重新挂载，避免把上一章内容带进新章节
            key={props.chapterInfo.id}
            ref={codeMirrorRef}
            value={content}
            onChange={handleContentChange}
            bridge={editorBridge}
          />
        </div>
        {aiWritingOpen && (
          <AIWritingPanel
            // 切换章节时重置面板内的动作与结果
            key={props.chapterInfo.id}
            bridge={editorBridge}
            novelPath={props.novelPath}
            chapterTitle={props.chapterInfo.title}
            chapterVolumes={props.chapterVolumes}
            onClose={() => setAiWritingOpen(false)}
          />
        )}
      </div>

      {/* 字数统计 */}
      <div className='px-4 py-2 bg-gray-50 border-t border-gray-200 text-sm text-gray-500 flex items-center gap-4'>
        <Tooltip title='中文字数'>
          <span className='flex items-center gap-1'>
            <FileTextOutlined />
            {wordCount.chinese.toLocaleString()} 字
          </span>
        </Tooltip>
        <Divider type='vertical' className='my-0' />
        <Tooltip title='英文单词数'>
          <span>{wordCount.english.toLocaleString()} 词</span>
        </Tooltip>
        <Divider type='vertical' className='my-0' />
        <Tooltip title='预计阅读时间'>
          <span className='flex items-center gap-1'>
            <ClockCircleOutlined />
            约 {readingTimeMinutes} 分钟
          </span>
        </Tooltip>
        {isDirty && (
          <>
            <Divider type='vertical' className='my-0' />
            <span className='text-orange-500'>• 有未保存的更改</span>
          </>
        )}
      </div>

      {/* AI 设定提取弹窗：仅在需要时挂载，避免无谓的隐藏动画 */}
      {extractModalOpen && (
        <LoreExtractModal
          chapterTitle={props.chapterInfo.title}
          content={content}
          onClose={() => setExtractModalOpen(false)}
        />
      )}

    </div>
  )
})

NovelEditor.displayName = 'NovelEditor'
