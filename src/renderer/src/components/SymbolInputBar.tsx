import { JSX, useEffect, useRef, useState } from 'react'
import Icon from '@mdi/react'
import { mdiPencilOutline } from '@mdi/js'
import { message } from './notifications'
import { ModalDialog } from './ModalDialog'
import { LocalStorageKeys } from '../utils/LocalStorageKeys'

interface SymbolInputBarProps {
  /** 点击符号时把文本插入到正文光标处 */
  onInsert: (text: string) => void
}

/** 默认符号列表：中文标点与常用写作符号 */
export const DEFAULT_SYMBOLS = [
  '，',
  '。',
  '、',
  '；',
  '：',
  '？',
  '！',
  '“',
  '”',
  '‘',
  '’',
  '（',
  '）',
  '《',
  '》',
  '【',
  '】',
  '——',
  '……',
  '·',
  '～',
  '￥',
  '%',
  '‰',
  '°',
  '±',
  '×',
  '÷',
  '≈',
  '≠',
  '≤',
  '≥',
  '→',
  '←',
  '↑',
  '↓',
  '★',
  '☆',
  '●',
  '○',
  '◆',
  '◇',
  '※'
]

/** 最多保留的符号数量 */
const MAX_SYMBOLS = 60

/** 单个符号的最大长度，避免误粘贴整段文字 */
const MAX_SYMBOL_LENGTH = 8

/**
 * 清洗符号列表：去空白、去重、限制长度与数量。
 * 返回空数组表示没有有效符号，由调用方决定是否回退默认。
 */
function sanitizeSymbols(input: unknown): string[] {
  if (!Array.isArray(input)) return []

  const result: string[] = []
  const seen = new Set<string>()
  for (const item of input) {
    if (typeof item !== 'string') continue
    const text = item.trim()
    if (!text || text.length > MAX_SYMBOL_LENGTH || seen.has(text)) continue
    seen.add(text)
    result.push(text)
    if (result.length >= MAX_SYMBOLS) break
  }
  return result
}

/** 读取本地保存的符号；缺失或损坏时回退默认列表 */
function loadSymbols(): string[] {
  try {
    const raw = localStorage.getItem(LocalStorageKeys.SYMBOL_BAR_ITEMS)
    if (!raw) return [...DEFAULT_SYMBOLS]
    const saved = sanitizeSymbols(JSON.parse(raw))
    return saved.length > 0 ? saved : [...DEFAULT_SYMBOLS]
  } catch (error) {
    console.error('读取快捷符号失败:', error)
    return [...DEFAULT_SYMBOLS]
  }
}

/** 保存符号列表；存储不可用时只影响下次启动 */
function persistSymbols(symbols: string[]): void {
  try {
    localStorage.setItem(LocalStorageKeys.SYMBOL_BAR_ITEMS, JSON.stringify(symbols))
  } catch (error) {
    console.error('保存快捷符号失败:', error)
  }
}

/**
 * 编辑器底部快捷符号条：点击符号插入正文，支持编辑列表与恢复默认。
 * 符号列表是全局偏好，不随小说切换。
 */
export const SymbolInputBar = (props: SymbolInputBarProps): JSX.Element => {
  const [symbols, setSymbols] = useState<string[]>(loadSymbols)
  // 编辑弹层：每行一个符号
  const [editOpen, setEditOpen] = useState(false)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const editorRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!editOpen || restoreOpen) return
    const handlePointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && !editorRef.current?.contains(event.target)) {
        setEditOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setEditOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [editOpen, restoreOpen])

  /** 打开编辑层时把当前符号填入文本框 */
  const handleOpenChange = (open: boolean): void => {
    if (open) {
      setDraft(symbols.join('\n'))
    }
    setEditOpen(open)
  }

  /** 保存编辑结果 */
  const handleSave = (): void => {
    const parsed = draft
      .split('\n')
      .map((item) => item.trim())
      .filter(Boolean)
    const next = sanitizeSymbols(parsed)
    if (next.length === 0) {
      message.warning('请至少保留一个符号')
      return
    }

    setSymbols(next)
    persistSymbols(next)
    setEditOpen(false)
    message.success('符号已保存')
  }

  /** 恢复默认符号：覆盖当前自定义列表 */
  const handleRestoreDefault = (): void => {
    const defaults = [...DEFAULT_SYMBOLS]
    setSymbols(defaults)
    persistSymbols(defaults)
    setDraft(defaults.join('\n'))
    setRestoreOpen(false)
    setEditOpen(false)
    message.success('已恢复默认符号')
  }

  const editor = (
    <div className='absolute bottom-full right-0 z-30 mb-2 w-72 rounded-lg border border-base-300 bg-base-100 p-3 shadow-lg'>
      <div className='mb-1 text-xs text-base-content/60'>
        每行一个符号，最多 {MAX_SYMBOLS} 个
      </div>
      <textarea
        aria-label='快捷符号列表'
        className='textarea textarea-sm w-full'
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        rows={8}
        placeholder={'，\n。\n……'}
      />
      <div className='mt-2 flex justify-end gap-2'>
        <button type='button' className='btn btn-sm' onClick={() => setRestoreOpen(true)}>
          恢复默认
        </button>
        <button type='button' className='btn btn-primary btn-sm' aria-label='保存符号' onClick={handleSave}>
          保存
        </button>
      </div>
    </div>
  )

  return (
    <div className='flex shrink-0 items-center gap-2 border-t border-base-300 bg-base-200 px-3 py-1'>
      {/* 符号区：数量较多时横向滚动，避免撑高编辑区 */}
      <div className='flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto'>
        {symbols.map((symbol, index) => (
          <button
            key={`${symbol}-${index}`}
            type='button'
            title={symbol}
            onClick={() => props.onInsert(symbol)}
            className='min-w-6 shrink-0 rounded px-1.5 py-0.5 text-sm text-base-content/70 transition-colors hover:bg-base-300 hover:text-primary'
          >
            {symbol}
          </button>
        ))}
      </div>

      <div ref={editorRef} className='relative shrink-0'>
        {editOpen && editor}
        <button
          type='button'
          className='btn btn-ghost btn-sm text-base-content/60'
          aria-label='编辑快捷符号'
          aria-expanded={editOpen}
          onClick={() => handleOpenChange(!editOpen)}
        >
          <Icon path={mdiPencilOutline} size={0.65} aria-hidden />
          编辑
        </button>
        <ModalDialog
          open={restoreOpen}
          title='恢复默认符号'
          onClose={() => setRestoreOpen(false)}
          footer={
            <div className='flex justify-end gap-2'>
              <button type='button' className='btn btn-sm' onClick={() => setRestoreOpen(false)}>取消</button>
              <button type='button' className='btn btn-primary btn-sm' onClick={handleRestoreDefault}>恢复</button>
            </div>
          }
        >
          当前自定义符号将被覆盖，确定恢复默认吗？
        </ModalDialog>
      </div>
    </div>
  )
}
