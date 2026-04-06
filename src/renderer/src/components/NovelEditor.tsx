import { useEffect, useRef, useState, useCallback } from 'react'
import {
  MDXEditor,
  MDXEditorMethods,
  markdownShortcutPlugin,
  headingsPlugin,
  listsPlugin,
  quotePlugin,
  thematicBreakPlugin,
  codeBlockPlugin,
  codeMirrorPlugin,
  linkPlugin,
  imagePlugin,
  tablePlugin,
  toolbarPlugin,
  UndoRedo,
  BoldItalicUnderlineToggles,
  BlockTypeSelect,
  CreateLink,
  InsertCodeBlock,
  InsertImage,
  InsertTable,
  InsertThematicBreak,
  ListsToggle,
  Separator
} from '@mdxeditor/editor'
import '@mdxeditor/editor/style.css'
import { Spin, message, Tooltip, Button, Divider } from 'antd'
import { LoadingOutlined, SaveOutlined, ClockCircleOutlined, FileTextOutlined } from '@ant-design/icons'
import { ChapterInfo } from '../types/novel'

interface NovelEditorProps {
  novelPath: string
  chapterInfo: ChapterInfo
  initialContent?: string
  onSave: (content: string) => Promise<boolean>
  onContentChange: (content: string) => void
}

export const NovelEditor = (props: NovelEditorProps): JSX.Element => {
  const editorRef = useRef<MDXEditorMethods>(null)
  const [content, setContent] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isDirty, setIsDirty] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const lastSavedContent = useRef('')

  // 加载章节内容
  useEffect(() => {
    if (props.initialContent !== undefined) {
      // 使用预加载的内容
      setContent(props.initialContent)
      lastSavedContent.current = props.initialContent
      setIsDirty(false)
      setIsLoading(false)
    } else {
      loadChapterContent()
    }
  }, [props.chapterInfo, props.initialContent])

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
  const saveContent = useCallback(async (): Promise<void> => {
    if (!isDirty) return

    setIsSaving(true)
    try {
      const success = await props.onSave(content)
      if (success) {
        lastSavedContent.current = content
        setIsDirty(false)
        message.success('保存成功')
      } else {
        message.error('保存失败')
      }
    } catch (error) {
      message.error('保存失败')
      console.error(error)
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

  // 键盘快捷键：Ctrl+S 保存
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.ctrlKey && event.key === 's') {
        event.preventDefault()
        saveContent()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [saveContent])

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
        <div className='flex items-center gap-2'>
          <Tooltip title='保存 (Ctrl+S)'>
            <Button
              type='primary'
              icon={<SaveOutlined />}
              onClick={saveContent}
              loading={isSaving}
              disabled={!isDirty}
              size='small'
            >
              保存
            </Button>
          </Tooltip>
        </div>
      </div>

      {/* 编辑器 */}
      <div className='flex-1 overflow-hidden'>
        <MDXEditor
          ref={editorRef}
          markdown={content}
          onChange={handleContentChange}
          plugins={[
            toolbarPlugin({
              toolbarContents: () => (
                <>
                  <UndoRedo />
                  <Separator />
                  <BoldItalicUnderlineToggles />
                  <Separator />
                  <BlockTypeSelect />
                  <Separator />
                  <ListsToggle />
                  <Separator />
                  <CreateLink />
                  <InsertImage />
                  <InsertTable />
                  <InsertThematicBreak />
                  <InsertCodeBlock />
                </>
              )
            }),
            markdownShortcutPlugin(),
            headingsPlugin(),
            listsPlugin(),
            quotePlugin(),
            thematicBreakPlugin(),
            linkPlugin(),
            imagePlugin(),
            tablePlugin(),
            codeBlockPlugin(),
            codeMirrorPlugin()
          ]}
          className='h-full overflow-auto'
          contentEditableClassName='prose max-w-none p-8 focus:outline-none'
        />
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
    </div>
  )
}
